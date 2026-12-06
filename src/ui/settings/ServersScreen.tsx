import { useState } from 'react';
import { useSession, useObservable } from '../hooks';
import { Button, IconButton, PageHeader, List, Row, EmptyState, Banner, Toggle } from '../kit';
import { Icon } from '../icons';
import { ServerEditorSheet } from './ServerEditorSheet';
import type { ServerRecord } from '../../app/records';

export function ServersScreen() {
  const session = useSession();
  const reg = useObservable(session.registry);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ServerRecord | null>(null);

  const openEditor = (s: ServerRecord | null) => { setEditing(s); setEditorOpen(true); };

  return (
    <>
      <PageHeader title="Servers" back={() => history.back()} actions={
        <IconButton icon="plus" label="Add server" onClick={() => openEditor(null)} />
      } />
      <div className="page"><div className="page-narrow stack">
        <Banner kind="info">
          Connect your own Ollama or OpenAI-compatible server (for example vLLM). Browsers require HTTPS for servers that aren’t on this computer, and the server must allow this site in its CORS settings.
          <details style={{ marginTop: 8 }}>
            <summary>How to allow this site</summary>
            <pre style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>OLLAMA_ORIGINS={location.origin} ollama serve</pre>
            <pre style={{ whiteSpace: 'pre-wrap' }}>vllm serve {"<model>"} --allowed-origins '["{location.origin}"]'</pre>
          </details>
        </Banner>

        {reg.servers.length === 0 ? (
          <EmptyState icon="server" title="No servers yet" action={
            <Button variant="primary" onClick={() => openEditor(null)}>Add server</Button>
          }>
            Homeroom works fully offline with on-device models. Add a server to use bigger models you host yourself.
          </EmptyState>
        ) : (
          <List>
            {reg.servers.map((s) => {
              const modelCount = reg.models.filter(m => m.providerId === s.id).length;
              const hasError = !!reg.errors[s.id];
              return (
                <Row key={s.id}
                  title={s.name}
                  subtitle={<>
                    <span className="wrap-anywhere">{`${s.kind === 'ollama' ? 'Ollama' : 'vLLM / OpenAI-compatible'} · ${s.baseURL}`}</span>
                    {s.enabled && hasError && <span style={{ display: 'block', color: 'var(--danger)', whiteSpace: 'normal' }}>{reg.errors[s.id]}</span>}
                  </>}
                  leading={<Icon name="server" size={20} />}
                  trailing={
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {s.enabled && !hasError && modelCount > 0 && (
                        <span className="badge badge-ok">{modelCount} models</span>
                      )}
                      <Toggle checked={s.enabled} onChange={(v) => void session.registry.setEnabled(s.id, v)} label={`Enable ${s.name}`} />
                      <IconButton icon="edit" label="Edit server" onClick={() => openEditor(s)} />
                    </div>
                  }
                />
              );
            })}
          </List>
        )}

        <div className="spacer" />
        <Button block icon="refresh" busy={reg.refreshing} onClick={() => void session.registry.refresh()}>Refresh</Button>
      </div></div>
      {editorOpen && <ServerEditorSheet server={editing} onClose={() => setEditorOpen(false)} />}
    </>
  );
}
