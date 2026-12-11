export type InstallPlatform = 'ios' | 'android' | 'other';

export interface InstallState {
  platform: InstallPlatform;
  standalone: boolean;
  canPrompt: boolean;
  dismissed: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;

function detectPlatform(): InstallPlatform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios';
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function detectStandalone(): boolean {
  if (matchMedia('(display-mode: standalone)').matches) return true;
  if (matchMedia('(display-mode: fullscreen)').matches) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  return false;
}

function readDismissed(): boolean {
  try {
    const raw = localStorage.getItem('homeroom.installCard.dismissedAt');
    if (!raw) return false;
    const ts = Number(raw);
    if (isNaN(ts)) return false;
    return Date.now() - ts < 14 * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

let cached: InstallState | null = null;

function buildState(): InstallState {
  return {
    platform: detectPlatform(),
    standalone: detectStandalone(),
    canPrompt: deferred !== null,
    dismissed: readDismissed(),
  };
}

function update(): void {
  const next = buildState();
  if (cached && cached.platform === next.platform && cached.standalone === next.standalone &&
      cached.canPrompt === next.canPrompt && cached.dismissed === next.dismissed) {
    return;
  }
  cached = next;
  for (const fn of listeners) fn();
}

const listeners = new Set<() => void>();

export function getInstallState(): InstallState {
  if (!cached) update();
  return cached!;
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const d = deferred;
  deferred = null;
  try {
    await d.prompt();
    const choice = await d.userChoice;
    if (choice.outcome === 'accepted') dismissInstall();
    update();
    return choice.outcome;
  } catch {
    update();
    return 'dismissed';
  }
}

export function dismissInstall(): void {
  try {
    localStorage.setItem('homeroom.installCard.dismissedAt', String(Date.now()));
  } catch { /* private mode */ }
  update();
}

// Module-level event listeners run at import time
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as BeforeInstallPromptEvent;
  update();
});

window.addEventListener('appinstalled', () => {
  deferred = null;
  dismissInstall();
});
