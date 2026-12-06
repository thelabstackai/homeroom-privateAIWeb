import { useState, useEffect } from 'react';
import { useApp, useObservable, useSession } from '../hooks';
import { PageHeader, Section, List, Row, Field, Toggle, Segmented, useFeedback } from '../kit';
import { Icon } from '../icons';
import { href } from '../router';
import { AppInfo } from '../appInfo';
import { RELOCK_OPTIONS } from '../../app/records';
import { ChangePasscodeSheet } from './ChangePasscodeSheet';
import { HFTokenSheet } from './HFTokenSheet';
import { formatBytes } from '../../core/models/memoryFit';

export function SettingsScreen() {
  const app = useApp();
  const session = useSession();
  const lock = useObservable(app.lock);
  const settings = useObservable(session.settings);
  const { hasToken } = useObservable(session.hfToken);
  useObservable(session.library); // storage total below re-renders with the model list
  const downloads = useObservable(session.downloads);
  const { toast, alert, confirm } = useFeedback();

  useEffect(() => { void session.downloads.refreshFreeSpace(); }, [session]);

  const [displayName, setDisplayName] = useState(settings.displayName);
  const [memory, setMemory] = useState(settings.memoryOverrideGB?.toString() ?? '');
  const save = (patch: Parameters<typeof session.settings.update>[0]) => {
    session.settings.update(patch).catch((e: unknown) => void alert('Something went wrong', e instanceof Error ? e.message : String(e)));
  };
  const handleNameBlur = async () => {
    try { await session.settings.update({ displayName }); } catch (e) { alert('Something went wrong', e instanceof Error ? e.message : String(e)); }
  };

  const [showChangePasscode, setShowChangePasscode] = useState(false);
  const [showHFToken, setShowHFToken] = useState(false);

  return (
    <>
      <PageHeader title="Settings" />
      <div className="page">
        <div className="page-narrow stack">
          {/* 1. Profile */}
          <Section title="Profile" footer={<span className="muted small">Stored only in this browser.</span>}>
            <Field label="Name">{(id) => (
              <input id={id} className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} onBlur={handleNameBlur} onKeyDown={(e) => e.key === 'Enter' && handleNameBlur()} />
            )}</Field>
          </Section>

          {/* 2. Security */}
          <Section title="Security" footer={<span className="muted small">Your data is encrypted with a key derived from your passcode. Homeroom locks when you leave the tab, after the delay above.</span>}>
            <List>
              <Row title="Change passcode" chevron onClick={() => setShowChangePasscode(true)} />
              {lock.biometricAvailable && (
                <Row title="Biometric unlock" trailing={<Toggle checked={lock.biometricEnabled} onChange={async (v) => {
                  try { if (v) await app.lock.enableBiometric(); else await app.lock.disableBiometric(); } catch (e) { void alert(v ? 'Couldn’t turn on biometrics' : 'Couldn’t turn off biometrics', e instanceof Error ? e.message : String(e)); }
                }} label="Biometric unlock" />} />
              )}
              <Row title="Auto-lock" trailing={<select className="select" style={{ width: 'auto' }} value={settings.relockTimeout} onChange={(e) => save({ relockTimeout: Number(e.target.value) })}>
                {RELOCK_OPTIONS.map((o) => <option key={o.seconds} value={o.seconds}>{o.label}</option>)}
              </select>} />
              <Row title="Lock now" leading={<Icon name="lock" size={20} />} onClick={() => app.lock.lock()} />
            </List>
          </Section>

          {/* 3. Models and servers */}
          <Section title="Models and servers">
            <List>
              <Row title="Servers" subtitle="Your Ollama or vLLM servers" chevron href={href({ name: 'servers' })} />
              <Row title="Pals" chevron href={href({ name: 'pals' })} />
              <Row title="Benchmark" chevron href={href({ name: 'benchmark' })} />
              <Row title="Hugging Face token" subtitle={hasToken ? 'Saved' : 'Optional — for gated models'} onClick={() => setShowHFToken(true)} chevron />
            </List>
          </Section>

          {/* 4. Chat */}
          <Section title="Chat">
            <List>
              <Row title="Show reasoning" trailing={<Toggle checked={settings.showReasoning} onChange={(v) => save({ showReasoning: v })} label="Show reasoning" />} />
              <Row title="Enter sends message" subtitle="Shift+Enter adds a new line" trailing={<Toggle checked={settings.enterToSend} onChange={(v) => save({ enterToSend: v })} label="Enter sends message" />} />
              <Row title="Appearance" trailing={<Segmented value={settings.theme} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(v) => save({ theme: v })} label="Appearance" />} />
            </List>
          </Section>

          {/* 5. On-device models */}
          <Section title="On-device models">
            <List>
              <Row title="Device memory" subtitle={settings.memoryOverrideGB ? 'Set by you' : 'Browser estimate — browsers hide the exact amount'} trailing={<input className="input" type="number" min={1} max={512} step={1} style={{ width: 96 }} placeholder={`${session.device.memoryGB}`} value={memory} aria-label="Device memory in GB" onChange={(e) => setMemory(e.target.value)} onBlur={() => {
                save({ memoryOverrideGB: memory.trim() === '' ? null : Number(memory) });
              }} />} />
              <Row title="Unload model when idle" trailing={<select className="select" style={{ width: 'auto' }} value={settings.autoUnloadMinutes} onChange={(e) => save({ autoUnloadMinutes: Number(e.target.value) })}>
                <option value={0}>Never</option>
                <option value={1}>1 minute</option>
                <option value={5}>5 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
              </select>} />
              <Row title="Storage used by models" subtitle={downloads.freeBytes !== null ? `${formatBytes(downloads.freeBytes)} available to this site` : undefined} trailing={<span>{formatBytes(session.library.storageBytes())}</span>} />
            </List>
          </Section>

          {/* 6. Data */}
          <Section title="Data">
            <List>
              <Row title="Delete all chats" danger onClick={async () => {
                if (!(await confirm({ title: 'Delete all chats?', message: 'This permanently deletes every conversation in this browser.', confirmLabel: 'Delete all', destructive: true }))) return;
                try { await session.conversations.deleteAll(); toast('Chats deleted'); } catch (e) { alert('Something went wrong', e instanceof Error ? e.message : String(e)); }
              }} />
              <Row title="Reset Homeroom" danger onClick={async () => {
                if (!(await confirm({ title: 'Reset Homeroom?', message: 'This erases your passcode, chats, servers, tokens, settings and downloaded models from this browser. It can’t be undone.', confirmLabel: 'Erase everything', destructive: true }))) return;
                try { await app.reset(); } catch (e) { alert('Something went wrong', e instanceof Error ? e.message : String(e)); }
              }} />
            </List>
          </Section>

          {/* 7. About */}
          <Section title="About" footer={<span className="muted small">{AppInfo.name} {AppInfo.version}</span>}>
            <List>
              <Row title="Privacy" chevron href={href({ name: 'privacy' })} />
              <Row title="About and acknowledgements" chevron href={href({ name: 'about' })} />
              <Row title="Contact support" href={AppInfo.supportURL()} />
              <Row title="Privacy policy" href={AppInfo.privacyPolicyURL} trailing={<Icon name="external" size={18} />} />
            </List>
          </Section>
        </div>
      </div>
      {showChangePasscode && <ChangePasscodeSheet onClose={() => setShowChangePasscode(false)} />}
      {showHFToken && <HFTokenSheet onClose={() => setShowHFToken(false)} />}
    </>
  );
}
