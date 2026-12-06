import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp, useObjectURL, useObservable, useSession } from '../hooks';
import { Banner, Button, EmptyState, IconButton, PageHeader, Sheet, copyText, useFeedback } from '../kit';
import { Icon } from '../icons';
import { href, navigate } from '../router';
import { Markdown } from './Markdown';
import { ModelPickerSheet } from './ModelPickerSheet';
import { AppInfo } from '../appInfo';
import type { ChatController } from '../../app/chat';
import type { StoredMessage } from '../../app/records';
import { MAX_IMAGES_PER_MESSAGE } from '../../app/images';

export function ChatScreen({ id }: { id: string }) {
  const session = useSession();
  const [chat, setChat] = useState<ChatController | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    void session.chat(id).then((c) => {
      if (!alive) return;
      if (!c.getState().conversation) setMissing(true);
      else setChat(c);
    });
    return () => { alive = false; };
  }, [session, id]);

  if (missing) {
    return (
      <>
        <PageHeader title="Chat" back={() => navigate({ name: 'chats' })} />
        <EmptyState icon="chat" title="Chat not found" action={<Button onClick={() => navigate({ name: 'chats' })}>Back to chats</Button>}>
          It may have been deleted.
        </EmptyState>
      </>
    );
  }
  if (!chat) return <PageHeader title="" back={() => navigate({ name: 'chats' })} />;
  return <ChatView chat={chat} />;
}

function ChatView({ chat }: { chat: ChatController }) {
  const session = useSession();
  const state = useObservable(chat);
  const settings = useObservable(session.settings);
  useObservable(session.registry); // model list changes
  useObservable(session.pals);
  const { confirm, toast } = useFeedback();
  const [picker, setPicker] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const model = chat.model();
  const pal = chat.pal;
  const busy = state.streamingId !== null;
  const conversation = state.conversation;

  // Stick to the bottom while streaming, unless the user scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [state.messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const deleteChat = async () => {
    if (!conversation) return;
    const ok = await confirm({ title: 'Delete this chat?', message: 'The conversation and its images are permanently deleted.', confirmLabel: 'Delete', destructive: true });
    if (!ok) return;
    await session.deleteConversation(conversation.id);
    navigate({ name: 'chats' }, true);
  };

  const lastAssistantId = [...state.messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div className="chat">
      <PageHeader
        back={() => navigate({ name: 'chats' })}
        title={<span>{pal && <span aria-hidden="true">{pal.emoji} </span>}{conversation?.title ?? 'Chat'}</span>}
        actions={<>
          <IconButton icon="edit" label="Rename chat" onClick={() => setRenaming(true)} />
          <IconButton icon="trash" label="Delete chat" onClick={() => void deleteChat()} disabled={busy} />
        </>}
      />

      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="chat-inner">
          {state.messages.length === 0 && (
            <EmptyState icon={pal ? 'sparkles' : 'chat'} title={pal ? `Chat with ${pal.name}` : 'Start a conversation'}>
              {model
                ? model.kind === 'local' ? `${model.displayName} runs on this device. Nothing you type leaves it.` : `Messages go only to your server “${session.registry.serverName(model.providerId)}”.`
                : <>Choose a model below, or <a href={href({ name: 'models', tab: 'recommended' })}>download one</a>.</>}
            </EmptyState>
          )}
          {state.messages.map((m) => (
            <MessageView key={m.id} chat={chat} message={m} streaming={m.id === state.streamingId} preparing={m.id === state.streamingId && state.preparing}
              showReasoning={settings.showReasoning} canRegenerate={!busy && m.id === lastAssistantId}
              onCopy={async (text) => toast((await copyText(text)) ? 'Copied' : 'Couldn’t copy')} />
          ))}
        </div>
      </div>

      <Composer chat={chat} enterToSend={settings.enterToSend} onPickModel={() => setPicker(true)} />

      {picker && <ModelPickerSheet selectedKey={state.modelKey} onSelect={(k) => void chat.selectModel(k)} onClose={() => setPicker(false)} />}
      {renaming && conversation && (
        <RenameSheet initial={conversation.title} onClose={() => setRenaming(false)}
          onSave={async (t) => { await session.conversations.rename(conversation.id, t); chat.refreshConversation(); }} />
      )}
    </div>
  );
}

function RenameSheet({ initial, onSave, onClose }: { initial: string; onSave: (t: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState(initial);
  const save = async () => { if (title.trim()) { await onSave(title); onClose(); } };
  return (
    <Sheet title="Rename chat" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()} disabled={!title.trim()}>Save</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input className="input" aria-label="Chat title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
      </form>
    </Sheet>
  );
}

function StoredImage({ chat, id }: { chat: ChatController; id: string }) {
  const [bytes, setBytes] = useState<Uint8Array<ArrayBuffer>>();
  useEffect(() => { let alive = true; void chat.image(id).then((b) => { if (alive) setBytes(b); }); return () => { alive = false; }; }, [chat, id]);
  const url = useObjectURL(bytes);
  return url ? <img src={url} alt="Attached image" /> : <div style={{ width: 120, height: 120 }} className="card" />;
}

function MessageView({ chat, message: m, streaming, preparing, showReasoning, canRegenerate, onCopy }:
  { chat: ChatController; message: StoredMessage; streaming: boolean; preparing: boolean; showReasoning: boolean; canRegenerate: boolean; onCopy: (t: string) => void }) {
  const { confirm } = useFeedback();

  if (m.role === 'user') {
    return (
      <div className="msg msg-user">
        {m.imageIds.length > 0 && <div className="msg-images">{m.imageIds.map((id) => <StoredImage key={id} chat={chat} id={id} />)}</div>}
        {m.content && <div className="bubble">{m.content}</div>}
      </div>
    );
  }

  const stats = m.stats;
  const speed = stats?.tokensPerSecond ? `${stats.tokensPerSecond.toFixed(1)} tokens/s` : null;
  const remove = async () => {
    if (await confirm({ title: 'Delete this response?', confirmLabel: 'Delete', destructive: true })) await chat.deleteMessage(m.id);
  };

  return (
    <div className="msg msg-ai">
      <div className="bubble">
        {showReasoning && m.reasoning && (
          <details className="reasoning" open={streaming && !m.content}>
            <summary>{streaming && !m.content ? 'Thinking…' : 'Reasoning'}</summary>
            {m.reasoning}
          </details>
        )}
        {m.content ? <Markdown text={m.content} />
          : streaming ? (preparing
            ? <span className="row small muted"><span className="spinner" /> Loading model…</span>
            : <span className="typing" aria-label="Generating"><i /><i /><i /></span>)
          : null}
        {m.error && <div style={{ marginTop: m.content ? 8 : 0 }}><Banner kind="danger">{m.error}</Banner></div>}
      </div>
      {!streaming && (
        <div className="msg-meta">
          <span title="This response was generated by an AI model and may be inaccurate.">AI-generated{m.modelName ? ` · ${m.modelName}` : ''}{speed ? ` · ${speed}` : ''}</span>
          <span className="msg-actions">
            {m.content && <IconButton icon="copy" label="Copy response" size={16} onClick={() => onCopy(m.content)} />}
            {m.content && (
              <a className="icon-btn" style={{ width: 30, height: 30 }} href={AppInfo.reportURL(m.modelName ?? 'Unknown', m.content)} aria-label="Report response" title="Report response">
                <Icon name="flag" size={16} />
              </a>
            )}
            {canRegenerate && <IconButton icon="refresh" label="Regenerate response" size={16} onClick={() => void chat.regenerate()} />}
            <IconButton icon="trash" label="Delete response" size={16} onClick={() => void remove()} />
          </span>
        </div>
      )}
    </div>
  );
}

function PendingThumb({ bytes, onRemove }: { bytes: Uint8Array<ArrayBuffer>; onRemove: () => void }) {
  const url = useObjectURL(bytes);
  return (
    <div className="thumb">
      {url && <img src={url} alt="Image to send" />}
      <button type="button" aria-label="Remove image" onClick={onRemove}><Icon name="close" size={12} /></button>
    </div>
  );
}

function Composer({ chat, enterToSend, onPickModel }: { chat: ChatController; enterToSend: boolean; onPickModel: () => void }) {
  const app = useApp();
  const state = useObservable(chat);
  const [text, setText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const model = chat.model();
  const busy = state.streamingId !== null;
  const canAttach = !!model?.supportsVision && state.pendingImages.length < MAX_IMAGES_PER_MESSAGE;
  const canSend = !busy && (text.trim().length > 0 || state.pendingImages.length > 0) && !!model;

  // Auto-grow the textarea.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const send = async () => {
    if (!canSend) return;
    const value = text;
    setText('');
    const sent = await chat.send(value);
    if (!sent) setText(value);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!model?.supportsVision) return;
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      files.forEach((f) => void chat.addImage(f));
    }
  };

  return (
    <div className="composer">
      <div className="composer-inner">
        {state.error && <Banner kind="danger" onDismiss={() => chat.dismissError()}>{state.error}</Banner>}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="model-chip" onClick={onPickModel} aria-label="Choose model">
            <Icon name={model?.kind === 'local' ? 'cpu' : 'server'} size={16} />
            <span>{model ? model.displayName : 'Choose a model'}</span>
            <Icon name="chevronDown" size={14} />
          </button>
        </div>
        {state.pendingImages.length > 0 && (
          <div className="pending-images">
            {state.pendingImages.map((img) => <PendingThumb key={img.id} bytes={img.bytes} onRemove={() => chat.removeImage(img.id)} />)}
          </div>
        )}
        <form className="composer-box" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {model?.supportsVision && (
            <>
              <IconButton icon="image" label="Attach image" onClick={() => { app.lock.expectExternalUI(); fileRef.current?.click(); }} disabled={!canAttach || busy} />
              <input ref={fileRef} type="file" accept="image/*" multiple hidden
                onChange={(e) => { [...(e.target.files ?? [])].forEach((f) => void chat.addImage(f)); e.target.value = ''; }} />
            </>
          )}
          <textarea ref={areaRef} rows={1} value={text} placeholder={model ? `Message ${model.displayName}` : 'Choose a model to start'}
            aria-label="Message" onChange={(e) => setText(e.target.value)} onPaste={onPaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && (enterToSend ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }} />
          {busy
            ? <button type="button" className="send-btn" aria-label="Stop generating" onClick={() => chat.stop()}><Icon name="stop" size={16} /></button>
            : <button type="submit" className="send-btn" aria-label="Send" disabled={!canSend}><Icon name="send" size={18} /></button>}
        </form>
        <div className="ai-note">AI responses can be inaccurate. Don’t rely on them for medical, legal or financial decisions.</div>
      </div>
    </div>
  );
}
