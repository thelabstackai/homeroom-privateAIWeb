import { useEffect, useState } from 'react';
import { SessionContext, useApp, useObservable } from './hooks';
import { FeedbackProvider, Spinner } from './kit';
import { LockScreen } from './lock/LockScreen';
import { Onboarding } from './lock/Onboarding';
import { Shell } from './Shell';
import { Icon } from './icons';
import { InstallPrompt } from './InstallPrompt';
import type { Theme } from '../app/records';

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return dark;
}

function ThemeSync({ theme }: { theme: Theme }) {
  const systemDark = useSystemDark();
  const dark = theme === 'dark' || (theme === 'system' && systemDark);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121418' : '#f6f3ee');
  }, [dark]);
  return null;
}

function UnlockedApp() {
  const app = useApp();
  const { session } = useObservable(app);
  if (!session) return <Splash />;
  return (
    <SessionContext.Provider value={session}>
      <SessionTheme />
      <Shell />
    </SessionContext.Provider>
  );
}

function SessionTheme() {
  const app = useApp();
  const settings = useObservable(app.session!.settings);
  return <ThemeSync theme={settings.theme} />;
}

function Splash() {
  return (
    <main className="lock-screen">
      <div className="lock-mark"><Icon name="shield" size={30} /></div>
      <Spinner />
    </main>
  );
}

function PrivacyShield() {
  return (
    <div className="shield" aria-hidden="true">
      <div className="lock-mark"><Icon name="lock" size={30} /></div>
    </div>
  );
}

function LockGate() {
  const app = useApp();
  const lock = useObservable(app.lock);
  return (
    <>
      {lock.status !== 'unlocked' && <ThemeSync theme="system" />}
      {lock.status === 'loading' && <Splash />}
      {lock.status === 'needsOnboarding' && <Onboarding />}
      {lock.status === 'locked' && <LockScreen />}
      {lock.status === 'unlocked' && <UnlockedApp />}
      {lock.shielded && lock.status === 'unlocked' && <PrivacyShield />}
    </>
  );
}

export function AppRoot() {
  const app = useApp();
  const { fatal } = useObservable(app);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void app.start().then(() => { if (!cancelled) setStarted(true); });
    return () => { cancelled = true; };
  }, [app]);

  if (fatal) {
    return (
      <main className="lock-screen">
        <div className="lock-mark"><Icon name="alert" size={30} /></div>
        <h1>Homeroom can’t start</h1>
        <p className="muted" style={{ maxWidth: 420 }}>{fatal}</p>
      </main>
    );
  }
  return <FeedbackProvider>{started ? <><LockGate /><InstallPrompt /></> : <Splash />}</FeedbackProvider>;
}
