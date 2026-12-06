import { useState } from 'react';
import { useApp, useObservable } from '../hooks';
import { Sheet, Field, Segmented, Button, Banner, useFeedback } from '../kit';
import { validatePasscode, type PasscodeKind } from '../../core/security';

export function ChangePasscodeSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const lock = useObservable(app.lock);
  const { toast } = useFeedback();
  const [current, setCurrent] = useState('');
  const [kind, setKind] = useState<PasscodeKind>(lock.passcodeKind);
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    setValidationError(null);
    const problem = validatePasscode(next, confirmation, kind);
    if (problem) { setValidationError(problem); return; }
    setBusy(true);
    try {
      await app.lock.changePasscode(current, next, kind);
      toast('Passcode changed');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleNextChange = (v: string) => {
    if (kind === 'numeric') setNext(v.replace(/\D/g, ''));
    else setNext(v);
  };

  return (
    <Sheet title="Change passcode" onClose={onClose} footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!current || !next || !confirmation} onClick={() => void handleSave()}>Save</Button>
      </>
    }>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void handleSave(); }}>
      <Field label="Current passcode">{(id) => <input id={id} className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
      <Segmented value={kind} options={[{ value: 'numeric', label: '6+ digits' }, { value: 'alphanumeric', label: 'Password' }]} onChange={(k) => { setKind(k); setNext(''); setConfirmation(''); setValidationError(null); }} label="Passcode kind" />
      <Field label="New passcode" error={validationError}>{(id) => <input id={id} className="input" type="password" autoComplete="new-password" inputMode={kind === 'numeric' ? 'numeric' : undefined} value={next} onChange={(e) => handleNextChange(e.target.value)} />}</Field>
      <Field label="Confirm new passcode">{(id) => <input id={id} className="input" type="password" autoComplete="new-password" inputMode={kind === 'numeric' ? 'numeric' : undefined} value={confirmation} onChange={(e) => setConfirmation(kind === 'numeric' ? e.target.value.replace(/\D/g, '') : e.target.value)} />}</Field>
      {error && <Banner kind="danger">{error}</Banner>}
      <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
