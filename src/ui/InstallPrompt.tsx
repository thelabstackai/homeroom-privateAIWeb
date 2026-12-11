import { useId, useEffect, useRef, useState } from 'react';
import { useSyncExternalStore } from 'react';
import { subscribeInstall, getInstallState, dismissInstall, promptInstall } from './install';
import { Button, IconButton } from './kit';
import { Icon } from './icons';

export function InstallPrompt() {
  const state = useSyncExternalStore(subscribeInstall, getInstallState);
  const [ready, setReady] = useState(false);
  const titleId = useId();
  const bodyId = useId();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1500);
    return () => clearTimeout(timer);
  }, []);

  const visible = ready && !state.standalone && !state.dismissed && state.platform !== 'other';
  const cardRef = useRef<HTMLElement>(null);

  // Reserve room at the bottom of the page while the card floats there, so no button is hidden behind it.
  useEffect(() => {
    const card = cardRef.current;
    if (!visible || !card) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty('--install-space', `${card.offsetHeight + 12}px`);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(card);
    return () => { ro.disconnect(); root.style.removeProperty('--install-space'); };
  }, [visible, state.canPrompt]);

  if (!visible) return null;

  const handleInstall = async () => {
    setBusy(true);
    try {
      await promptInstall();
    } catch {
      // Browser shows its own UI; ignore errors here.
    } finally {
      setBusy(false);
    }
  };

  if (state.platform === 'ios') {
    return (
      <aside ref={cardRef} className="install-card" role="dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
        <img className="install-icon" src="/icon-192.png" alt="" width={44} height={44} />
        <div className="install-text">
          <strong id={titleId}>Add Homeroom to your Home Screen</strong>
          <p id={bodyId} className="small muted">
            Tap Share <Icon name="share" size={16} className="install-inline-icon" /> (in newer Safari: ••• then Share),
            then <b>Add to Home Screen</b> <Icon name="plusSquare" size={16} className="install-inline-icon" />.
          </p>
          <p className="small faint">
            Opens like an app and works offline. Set it up from the new icon: it keeps its own private storage.
          </p>
        </div>
        <IconButton icon="close" label="Not now" onClick={dismissInstall} size={18} />
      </aside>
    );
  }

  // Android
  if (state.canPrompt) {
    return (
      <aside ref={cardRef} className="install-card" role="dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
        <img className="install-icon" src="/icon-192.png" alt="" width={44} height={44} />
        <div className="install-text">
          <strong id={titleId}>Add Homeroom to your Home Screen</strong>
          <p id={bodyId} className="small muted">
            Opens full screen like an app, and works offline.
          </p>
          <Button variant="primary" small icon="download" busy={busy} onClick={handleInstall}>
            Install
          </Button>
        </div>
        <IconButton icon="close" label="Not now" onClick={dismissInstall} size={18} />
      </aside>
    );
  }

  return (
    <aside ref={cardRef} className="install-card" role="dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
      <img className="install-icon" src="/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text">
        <strong id={titleId}>Add Homeroom to your Home Screen</strong>
        <p id={bodyId} className="small muted">
          Open your browser menu ⋮ and choose Add to Home screen or Install app.
        </p>
      </div>
      <IconButton icon="close" label="Not now" onClick={dismissInstall} size={18} />
    </aside>
  );
}
