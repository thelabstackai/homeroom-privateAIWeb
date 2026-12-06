import { useEffect, useRef, useState } from 'react';
import { useApp, useObservable, useTicker } from '../hooks';
import { Button, formatDuration, useFeedback } from '../kit';
import { Icon } from '../icons';

export function LockScreen() {
  const app = useApp();
  const lock = useObservable(app.lock);
  const { confirm } = useFeedback();
  const [entry, setEntry] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lockedOut = lock.lockoutRemainingMs > 0;
  useTicker(lockedOut);

  // Count the lockout down from the stored deadline.
  useEffect(() => {
    if (!lockedOut) return;
    const t = setInterval(() => void app.lock.refreshLockout(), 1000);
    return () => clearInterval(t);
  }, [lockedOut, app.lock]);

  useEffect(() => { inputRef.current?.focus(); }, [lock.passcodeKind]);

  const submit = async (value = entry) => {
    if (!value || busy || lockedOut) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await app.lock.unlock(value);
      if (r.status === 'wrong') {
        setShake(true);
        setTimeout(() => setShake(false), 400);
        setMessage(r.remainingFreeAttempts > 0
          ? `Wrong passcode. ${r.remainingFreeAttempts} ${r.remainingFreeAttempts === 1 ? 'attempt' : 'attempts'} left before a delay.`
          : 'Wrong passcode.');
      } else if (r.status === 'lockedOut') {
        setMessage(null);
      }
    } finally {
      setEntry('');
      setBusy(false);
    }
  };

  const biometric = async () => {
    setMessage(null);
    try {
      const ok = await app.lock.unlockWithBiometric();
      if (!ok) setMessage('Biometric unlock didn’t work. Enter your passcode.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const forgot = async () => {
    const ok = await confirm({
      title: 'Reset Homeroom?',
      message: 'Your passcode can’t be recovered: your data is encrypted with it. Resetting permanently erases all chats, servers, tokens, settings and downloaded models in this browser.',
      confirmLabel: 'Erase everything',
      destructive: true,
    });
    if (ok) await app.reset();
  };

  const numeric = lock.passcodeKind === 'numeric';
  const press = (d: string) => { if (!busy && !lockedOut && entry.length < 32) setEntry((e) => e + d); };

  return (
    <main className="lock-screen">
      <div className="lock-mark"><Icon name="lock" size={30} /></div>
      <div className="stack" style={{ gap: 6 }}>
        <h1>Homeroom is locked</h1>
        <p className="muted">{numeric ? 'Enter your passcode' : 'Enter your password'}</p>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ width: '100%', maxWidth: 320 }} className="stack">
        {numeric ? (
          <>
            <div className={`pin-dots ${shake ? 'shake' : ''}`} aria-hidden="true">
              {Array.from({ length: Math.max(6, entry.length) }, (_, i) => <span key={i} className={i < entry.length ? 'on' : ''} />)}
            </div>
            {/* Hidden real input so hardware keyboards and password managers work. */}
            <input ref={inputRef} className="sr-only" aria-label="Passcode" inputMode="numeric" autoComplete="current-password" type="password"
              value={entry} disabled={lockedOut} onChange={(e) => setEntry(e.target.value.replace(/\D/g, '').slice(0, 32))} />
          </>
        ) : (
          <input ref={inputRef} className={`input ${shake ? 'pin-dots shake' : ''}`} type="password" aria-label="Password" autoComplete="current-password"
            value={entry} disabled={lockedOut} onChange={(e) => setEntry(e.target.value)} style={{ height: 48, textAlign: 'center' }} />
        )}
        <div aria-live="polite" style={{ minHeight: 22 }}>
          {lockedOut
            ? <p className="small" style={{ color: 'var(--danger)' }}>Too many attempts. Try again in {formatDuration(lock.lockoutRemainingMs)}.</p>
            : message && <p className="small" style={{ color: 'var(--danger)' }}>{message}</p>}
        </div>
        {!numeric && <Button type="submit" variant="primary" block busy={busy} disabled={!entry || lockedOut}>Unlock</Button>}
      </form>

      {numeric && (
        <div className="keypad" aria-label="Keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} disabled={lockedOut}>{d}</button>
          ))}
          <button type="button" className="plain" onClick={() => setEntry((e) => e.slice(0, -1))} disabled={!entry}>Delete</button>
          <button type="button" onClick={() => press('0')} disabled={lockedOut}>0</button>
          <button type="button" className="plain" onClick={() => void submit()} disabled={entry.length < 6 || busy || lockedOut}
            style={{ color: entry.length >= 6 ? 'var(--accent)' : undefined }}>
            {busy ? '…' : 'Enter'}
          </button>
        </div>
      )}

      <div className="stack" style={{ alignItems: 'center', gap: 8 }}>
        {lock.biometricEnabled && (
          <Button icon="fingerprint" onClick={() => void biometric()}>Unlock with biometrics</Button>
        )}
        <Button variant="ghost" small onClick={() => void forgot()}>Forgot passcode?</Button>
      </div>
    </main>
  );
}
