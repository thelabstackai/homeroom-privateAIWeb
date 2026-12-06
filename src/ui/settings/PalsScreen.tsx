import { useState } from 'react';
import { useSession, useObservable } from '../hooks';
import { Button, IconButton, PageHeader, List, Row, EmptyState } from '../kit';
import { navigate } from '../router';
import type { Pal } from '../../app/records';
import { PalEditorSheet } from './PalEditorSheet';

export function PalsScreen() {
  const session = useSession();
  const { pals } = useObservable(session.pals);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Pal | null>(null);

  const openEditor = (p: Pal | null) => { setEditing(p); setEditorOpen(true); };

  return (
    <>
      <PageHeader title="Pals" back={() => history.back()} actions={
        <IconButton icon="plus" label="New pal" onClick={() => openEditor(null)} />
      } />
      <div className="page"><div className="page-narrow stack">
        <p className="muted">Pals are reusable personas: a name, an emoji and instructions that start every chat with them.</p>

        {pals.length === 0 ? (
          <EmptyState icon="sparkles" title="No pals yet" action={
            <Button variant="primary" onClick={() => openEditor(null)}>Create a pal</Button>
          } />
        ) : (
          <List>
            {pals.map((p) => (
              <Row key={p.id}
                title={p.name}
                subtitle={p.systemPrompt.slice(0, 80)}
                leading={<span style={{ fontSize: 24 }}>{p.emoji}</span>}
                trailing={
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Button small onClick={async () => {
                      const c = await session.conversations.create({ palId: p.id, modelKey: p.defaultModelKey });
                      navigate({ name: 'chat', id: c.id });
                    }}>Chat</Button>
                    <IconButton icon="edit" label="Edit pal" onClick={() => openEditor(p)} />
                  </div>
                }
              />
            ))}
          </List>
        )}
      </div></div>
      {editorOpen && <PalEditorSheet pal={editing} onClose={() => setEditorOpen(false)} />}
    </>
  );
}
