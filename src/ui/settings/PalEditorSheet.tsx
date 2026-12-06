import { useState } from 'react';
import { useSession, useObservable } from '../hooks';
import { Button, Sheet, Field, Banner, useFeedback } from '../kit';
import type { Pal } from '../../app/records';

export function PalEditorSheet({ pal, onClose }: { pal: Pal | null; onClose: () => void }) {
  const session = useSession();
  const { confirm, toast } = useFeedback();
  const reg = useObservable(session.registry);
  const [name, setName] = useState(pal?.name ?? '');
  const [emoji, setEmoji] = useState(pal?.emoji ?? '🤖');
  const [systemPrompt, setSystemPrompt] = useState(pal?.systemPrompt ?? '');
  const [model, setModel] = useState<string>(pal?.defaultModelKey ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setBusy(true); setError(null);
    try {
      await session.pals.save({ name, emoji, systemPrompt, defaultModelKey: model || null }, pal?.id);
      toast('Pal saved');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const handleDelete = async () => {
    if (!pal) return;
    if (!(await confirm({ title: `Delete ${pal.name}?`, message: 'Existing chats with this pal are kept.', destructive: true, confirmLabel: 'Delete' }))) return;
    try {
      await session.pals.delete(pal.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Sheet title={pal ? 'Edit pal' : 'New pal'} onClose={onClose}
      footer={
        <>
          {pal && <Button variant="danger" onClick={() => void handleDelete()}>Delete</Button>}
          <Button variant="primary" onClick={() => void handleSave()} busy={busy}>Save</Button>
        </>
      }>
      <div className="stack">
        {error && <Banner kind="danger" onDismiss={() => setError(null)}>{error}</Banner>}

        <Field label="Emoji">{(id) => (
          <input id={id} className="input" maxLength={4} style={{ width: 80 }} value={emoji} onChange={(e) => setEmoji(e.target.value)} />
        )}</Field>

        <Field label="Name">{(id) => (
          <input id={id} className="input" placeholder="Pal name" value={name} onChange={(e) => setName(e.target.value)} />
        )}</Field>

        <Field label="Instructions">{(id) => (
          <textarea id={id} className="textarea" rows={6} placeholder="You are a patient tutor who explains things step by…" value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
        )}</Field>

        <Field label="Preferred model">{(id) => (
          <select id={id} className="select" value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">Use the chat's model</option>
            {reg.models.map((m) => (
              <option key={m.key} value={m.key}>{m.displayName} — {session.registry.serverName(m.providerId)}</option>
            ))}
          </select>
        )}</Field>
      </div>
    </Sheet>
  );
}
