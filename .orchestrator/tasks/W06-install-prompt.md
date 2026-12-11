# W06: "Add to Home Screen" floating card (mobile only)

On phones/tablets opened in a normal browser tab (NOT already running from the home screen), show a floating card
near the bottom of the screen that helps the user add Homeroom to their home screen.

## Files to create

### 1. `src/ui/install.ts` (new, no React import)
A tiny external store. Module-level code runs at import time (it is imported before React renders):
```ts
export type InstallPlatform = 'ios' | 'android' | 'other';
export interface InstallState {
  platform: InstallPlatform;
  standalone: boolean;   // already running as a home-screen app
  canPrompt: boolean;    // Android/Chromium: a deferred beforeinstallprompt event is available
  dismissed: boolean;    // user closed the card within the last 14 days, or the app was installed
}
export function getInstallState(): InstallState;          // returns the SAME object until something changes
export function subscribeInstall(listener: () => void): () => void;
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'>;
export function dismissInstall(): void;                    // stores Date.now(), hides the card
```
- Platform: `ios` if `/iPhone|iPad|iPod/.test(navigator.userAgent)` OR (`navigator.platform === 'MacIntel' &&
  navigator.maxTouchPoints > 1`) (iPadOS); `android` if `/Android/i.test(navigator.userAgent)`; else `other`.
- standalone: `matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true`.
- `BeforeInstallPromptEvent` is not in lib.dom: declare a local interface
  `interface BeforeInstallPromptEvent extends Event { prompt(): Promise<void>; readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }`.
- At import time: `window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as BeforeInstallPromptEvent; update(); })`
  and `window.addEventListener('appinstalled', () => { deferred = null; markDismissed(); })`.
- `promptInstall`: if no deferred event return 'unavailable'; else call `prompt()`, await `userChoice`, set deferred = null
  (an event can be used only once), if accepted also mark dismissed, update, return the outcome.
- Dismissal persistence: localStorage key `homeroom.installCard.dismissedAt` (epoch ms as string). Wrap EVERY
  localStorage access in try/catch (Safari private mode throws). dismissed = stored value exists and is < 14 days old.
- `update()` must build a NEW state object only when a field actually changed, then call all listeners.
  `getInstallState` must return a cached object (useSyncExternalStore requires a stable snapshot, otherwise React
  loops forever).

### 2. `src/ui/InstallPrompt.tsx` (new) — `export function InstallPrompt()`
- Read state with `useSyncExternalStore(subscribeInstall, getInstallState)`.
- Render nothing when: `standalone`, `dismissed`, `platform === 'other'`, or before a 1500 ms delay after mount has
  elapsed (useState + setTimeout in useEffect with cleanup).
- Markup (class names are fixed; the CSS already exists in styles.css):
```
<aside className="install-card" role="dialog" aria-labelledby={titleId} aria-describedby={bodyId}>
  <img className="install-icon" src="/icon-192.png" alt="" width={44} height={44} />
  <div className="install-text">
    <strong id={titleId}>Add Homeroom to your Home Screen</strong>
    <p id={bodyId} className="small muted"> ...platform text... </p>
    ...action...
  </div>
  <IconButton icon="close" label="Not now" onClick={dismissInstall} size={18} />
</aside>
```
- iOS text: `Opens full screen like an app, and works offline. Tap Share` + ` <Icon name="share" size={16} className="install-inline-icon" /> `
  + `, then ` + `<b>Add to Home Screen</b>` + ` <Icon name="plusSquare" size={16} className="install-inline-icon" />.`
  Then a second paragraph `<p className="small faint">` with:
  `Don’t see Share? Tap ••• first. Set up Homeroom from the Home Screen icon: it keeps its own private storage, separate from this browser tab.`
- Android with `canPrompt`: text `Opens full screen like an app, and works offline.` and a
  `<Button variant="primary" small icon="download" busy={busy} onClick={…}>Install</Button>` that awaits
  `promptInstall()` (busy flag in useState, reset in finally). Errors from prompt are caught and ignored (the browser
  shows its own UI).
- Android without `canPrompt`: text `Open your browser menu ⋮ and choose Add to Home screen or Install app.`
- Import Button, IconButton from './kit' and Icon from './icons'. Use `useId()` for the ids.

### 3. `src/ui/AppRoot.tsx` (replace; read-only copy given as context)
Identical, except `AppRoot` renders the card on every screen once started:
`return <FeedbackProvider>{started ? <><LockGate /><InstallPrompt /></> : <Splash />}</FeedbackProvider>;`
and imports `{ InstallPrompt }` from './InstallPrompt'. Change nothing else.

IconName already includes 'share' and 'plusSquare' (added by the reviewer). Output exactly these three files.
