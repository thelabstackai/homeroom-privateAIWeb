import { useState } from 'react';
import { useSession, useObservable } from '../hooks';
import { Sheet, Field, Button, Banner, useFeedback } from '../kit';

export function HFTokenSheet({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const { hasToken } = useObservable(session.hfToken);
  const { toast, alert, confirm } = useFeedback();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    setBusy(true);
    try {
      const user = await session.hf.whoAmI(token.trim());
      await session.hfToken.save(token.trim());
      toast(`Signed in as ${user}`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!(await confirm({ title: 'Remove token?', message: 'Homeroom will no longer be able to download gated models. The token itself stays valid on huggingface.co until you revoke it there.', confirmLabel: 'Remove', destructive: true }))) return;
    try { await session.hfToken.save(null); onClose(); } catch (e) { void alert('Something went wrong', e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Sheet title="Hugging Face token" onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!token.trim()} onClick={() => void handleSave()}>{hasToken ? 'Replace token' : 'Verify and save'}</Button>
      </>
    }>
      <div className="muted small" style={{ marginBottom: 16 }}>
        A Hugging Face access token lets you download gated models (for example Llama or Gemma) after you accept their license on huggingface.co. It is stored encrypted in this browser and sent only to huggingface.co.
      </div>
      <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noopener noreferrer">Create a read token on huggingface.co</a>
      <Field label={hasToken ? 'New access token' : 'Access token'} hint={hasToken ? 'A token is saved. Enter a new one to replace it.' : undefined}>{(id) => <input id={id} className="input" type="password" autoComplete="off" placeholder="hf_…" value={token} onChange={(e) => setToken(e.target.value)} />}</Field>
      {error && <Banner kind="danger">{error}</Banner>}
      {hasToken && (
        <div style={{ marginTop: 16 }}>
          <Button variant="danger" onClick={handleRemove}>Remove token</Button>
        </div>
      )}
    </Sheet>
  );
}
