import { useState } from 'react';
import { PageHeader, Section, List, Button, IconButton, EmptyState, Banner, Sheet, Field, formatDate, useFeedback } from '../kit';
import { useSession, useObservable } from '../hooks';
import { href, navigate } from '../router';

export function ChatListScreen() {
  const session = useSession();
  useObservable(session.conversations); // re-render on changes; `filtered()` reads the current list
  const pals = useObservable(session.pals);
  const settings = useObservable(session.settings);
  const reg = useObservable(session.registry);
  const { confirm, alert } = useFeedback();
  const report = (e: unknown) => void alert('Something went wrong', e instanceof Error ? e.message : String(e));
  const startChat = async (opts: { palId?: string | null; modelKey?: string | null }) => {
    try {
      const c = await session.conversations.create(opts);
      navigate({ name: 'chat', id: c.id });
    } catch (e) {
      report(e);
    }
  };

  const [search, setSearch] = useState('');
  const filtered = session.conversations.filtered(search);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');


  return (
    <>
      <PageHeader
        title={settings.displayName ? `Hi, ${settings.displayName}` : 'Chats'}
        actions={
          <IconButton icon="plus" label="New chat" onClick={() => void startChat({ modelKey: settings.defaultModelKey })} />
        }
      />
      <div className="page">
        <div className="page-narrow stack">
          <input
            className="input"
            type="search"
            aria-label="Search chats"
            placeholder="Search chats…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {reg.models.length === 0 && (
            <Banner kind="info">
              No models yet. Download one under Models or add your own server.
              <div style={{ marginTop: 8 }}>
                <a href={href({ name: 'models', tab: 'recommended' })}>Download a model</a> ·{' '}
                <a href={href({ name: 'servers' })}>Add a server</a>
              </div>
            </Banner>
          )}

          {pals.pals.length > 0 && (
            <Section title="Pals">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {pals.pals.map(p => (
                  <Button key={p.id} small onClick={() => void startChat({ palId: p.id, modelKey: p.defaultModelKey })}>
                    <span style={{ marginRight: 4 }}>{p.emoji}</span> {p.name}
                  </Button>
                ))}
              </div>
            </Section>
          )}

          {filtered.length === 0 && (
            <EmptyState icon="chat" title={search ? 'No matching chats' : 'No chats yet'}>
              {search ? undefined : 'Start a conversation. Everything stays in this browser.'}
              {!search && <Button variant="primary" onClick={() => void startChat({ modelKey: settings.defaultModelKey })}>New chat</Button>}
            </EmptyState>
          )}

          {filtered.length > 0 && <List>
            {filtered.map(c => {
              const pal = c.palId ? pals.pals.find(p => p.id === c.palId) : undefined;
              return (
                <div key={c.id} className="list-row" style={{ display: 'flex', alignItems: 'center' }}>
                  <a href={href({ name: 'chat', id: c.id })} className="main" style={{ textDecoration: 'none', color: 'inherit', flex: 1 }}>
                    <div className="title">{c.title}</div>
                    <div className="sub">
                      {formatDate(c.updatedAt)}{pal ? ` · ${pal.emoji} ${pal.name}` : ''}
                    </div>
                  </a>
                  <IconButton icon="more" label="Options" size={16} onClick={() => {
                    setSheetId(c.id);
                    setRenameTitle(c.title);
                    setSheetOpen(true);
                  }} />
                </div>
              );
            })}
          </List>}
        </div>
      </div>

      {sheetOpen && sheetId && (
        <Sheet title="Chat options" onClose={() => setSheetOpen(false)}>
          <Field label="Rename">
            {(id) => (
              <input
                id={id}
                className="input"
                value={renameTitle}
                onChange={(e) => setRenameTitle(e.target.value)}
              />
            )}
          </Field>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <Button variant="primary" disabled={!renameTitle.trim()} onClick={async () => {
              try { await session.conversations.rename(sheetId, renameTitle); setSheetOpen(false); } catch (e) { report(e); }
            }}>Save</Button>
            <Button variant="danger" onClick={async () => {
              if (!(await confirm({ title: 'Delete chat?', message: 'This will remove the conversation and all its messages.', confirmLabel: 'Delete', destructive: true }))) return;
              try { await session.deleteConversation(sheetId); setSheetOpen(false); } catch (e) { report(e); }
            }}>Delete chat</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}
