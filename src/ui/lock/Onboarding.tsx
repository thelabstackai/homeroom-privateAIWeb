import { useState } from 'react';
import { useApp, useObservable } from '../hooks';
import { Banner, Button, Field, Segmented, Toggle, useFeedback } from '../kit';
import { Icon, type IconName } from '../icons';
import { validatePasscode, type PasscodeKind } from '../../core/security';
import { requestPersistentStorage } from '../../core/models/device';

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'cpu', title: 'AI that runs on this device', text: 'Download open models and chat fully offline. Nothing you type leaves your device.' },
  { icon: 'server', title: 'Or use your own server', text: 'Connect your self-hosted Ollama or vLLM. Homeroom never runs a server of its own.' },
  { icon: 'lock', title: 'Locked and encrypted', text: 'Everything is encrypted in this browser with a key from your passcode. There are no accounts and no tracking.' },
];

type Step = 'welcome' | 'name' | 'passcode' | 'biometric';

export function Onboarding() {
  const app = useApp();
  const lock = useObservable(app.lock);
  const { alert } = useFeedback();
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<PasscodeKind>('numeric');
  const [passcode, setPasscode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [biometric, setBiometric] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const steps: Step[] = lock.biometricAvailable ? ['welcome', 'name', 'passcode', 'biometric'] : ['welcome', 'name', 'passcode'];
  const index = steps.indexOf(step);

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      void requestPersistentStorage();
      const r = await app.lock.completeOnboarding({ displayName: name, passcode, kind, enableBiometric: biometric });
      if (r.biometricError) {
        // Setup is complete; biometrics can be turned on later in Settings.
        void alert('Biometric unlock wasn’t turned on', `${r.biometricError} You can try again in Settings → Security.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const nextFromPasscode = () => {
    const problem = validatePasscode(passcode, confirmation, kind);
    setPasscodeError(problem);
    if (problem) return;
    if (lock.biometricAvailable) setStep('biometric');
    else void finish();
  };

  return (
    <main className="onboarding">
      <div className="card">
        <div className="steps" aria-hidden="true">{steps.map((s, i) => <span key={s} className={i <= index ? 'on' : ''} />)}</div>

        {step === 'welcome' && (
          <>
            <div className="lock-mark" style={{ width: 56, height: 56 }}><Icon name="shield" size={28} /></div>
            <div className="stack" style={{ gap: 6 }}>
              <h1>Homeroom Private AI</h1>
              <p className="muted">A private AI chat that stays yours.</p>
            </div>
            <div className="stack" style={{ gap: 14 }}>
              {FEATURES.map((f) => (
                <div className="feature" key={f.title}>
                  <div className="ico"><Icon name={f.icon} size={20} /></div>
                  <div><h3>{f.title}</h3><p className="small muted">{f.text}</p></div>
                </div>
              ))}
            </div>
            <Button variant="primary" block onClick={() => setStep('name')}>Get started</Button>
          </>
        )}

        {step === 'name' && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); setStep('passcode'); }}>
            <h2>What should we call you?</h2>
            <p className="small muted">Optional. Your name is stored only in this browser and is never sent anywhere, including to AI models.</p>
            <Field label="Name">{(id) => <input id={id} className="input" autoFocus value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />}</Field>
            <div className="row">
              <Button onClick={() => setStep('welcome')}>Back</Button>
              <div className="spacer" />
              <Button type="submit" variant="primary">{name.trim() ? 'Continue' : 'Skip'}</Button>
            </div>
          </form>
        )}

        {step === 'passcode' && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); nextFromPasscode(); }}>
            <h2>Create a passcode</h2>
            <p className="small muted">It encrypts your chats, servers and tokens. It can’t be recovered: if you forget it, the only option is to erase Homeroom.</p>
            <Segmented label="Passcode type" value={kind} onChange={(k) => { setKind(k); setPasscode(''); setConfirmation(''); setPasscodeError(null); }}
              options={[{ value: 'numeric', label: '6+ digits' }, { value: 'alphanumeric', label: 'Password' }]} />
            <Field label={kind === 'numeric' ? 'Passcode' : 'Password'} hint={kind === 'numeric' ? 'At least 6 digits, not a simple sequence.' : 'At least 8 characters with letters and a number or symbol.'}>
              {(id) => <input id={id} className="input" type="password" autoFocus autoComplete="new-password" inputMode={kind === 'numeric' ? 'numeric' : 'text'}
                value={passcode} onChange={(e) => setPasscode(kind === 'numeric' ? e.target.value.replace(/\D/g, '') : e.target.value)} />}
            </Field>
            <Field label="Confirm" error={passcodeError}>
              {(id) => <input id={id} className="input" type="password" autoComplete="new-password" inputMode={kind === 'numeric' ? 'numeric' : 'text'}
                value={confirmation} onChange={(e) => setConfirmation(kind === 'numeric' ? e.target.value.replace(/\D/g, '') : e.target.value)} />}
            </Field>
            {error && <Banner kind="danger">{error}</Banner>}
            <div className="row">
              <Button onClick={() => setStep('name')} disabled={busy}>Back</Button>
              <div className="spacer" />
              <Button type="submit" variant="primary" busy={busy} disabled={!passcode || !confirmation}>Continue</Button>
            </div>
          </form>
        )}

        {step === 'biometric' && (
          <div className="stack">
            <h2>Unlock with biometrics?</h2>
            <p className="small muted">Use Face ID, Touch ID, Windows Hello or your fingerprint instead of typing your passcode. Your passcode still works.</p>
            <div className="list">
              <div className="list-row">
                <Icon name="fingerprint" />
                <div className="main"><div className="title">Biometric unlock</div></div>
                <Toggle label="Biometric unlock" checked={biometric} onChange={setBiometric} />
              </div>
            </div>
            {error && <Banner kind="danger">{error}</Banner>}
            <div className="row">
              <Button onClick={() => setStep('passcode')} disabled={busy}>Back</Button>
              <div className="spacer" />
              <Button variant="primary" busy={busy} onClick={() => void finish()}>Finish</Button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
