# CONVENTIONS (architecture contract)

## Stack and dependencies
- React 19 + TypeScript + Vite. The ONLY runtime dependencies are react, react-dom and @wllama/wllama.
  Never import any other package (no router, no UI kit, no markdown library, no icons package, no date library).
- Styling: the global classes in src/ui/styles.css (listed below) plus small inline `style={{…}}` for one-off spacing.
  No CSS modules, no CSS-in-JS libraries, no Tailwind, no new .css files.

## Where things live
- `src/core/**`  pure logic (crypto, providers, model files). UI never calls fetch/IndexedDB/OPFS directly.
- `src/app/**`   stores (Observable subclasses) and controllers. ALL state changes go through their methods.
- `src/ui/**`    React screens. Screens are thin: read state with hooks, call store methods, render.

## Reading state
```ts
const session = useSession();                         // from '../hooks' (or '../../ui/hooks' depending on depth)
const { models, loadedId } = useObservable(session.library);   // re-renders on change
```
- `useObservable(store)` returns the immutable state snapshot of any store (library, downloads, registry,
  conversations, pals, benchmarks, settings, hfToken, a ChatController, app.lock …).
- Methods are called on the store object itself: `await session.library.unload()`.
- Never mutate a state snapshot. Never keep store state copies in useState (derive instead).
- Local UI state (form fields, open sheets, busy flags) lives in useState.

## Navigation
- Hash router in src/ui/router.ts: `href(route)` for <a href>, `navigate(route)` in handlers. Routes:
  { name: 'chats' } | { name: 'chat', id } | { name: 'models', tab: 'downloaded'|'recommended'|'huggingFace' } |
  { name: 'hfRepo', repo } | { name: 'settings' } | { name: 'servers' } | { name: 'pals' } | { name: 'benchmark' } |
  { name: 'privacy' } | { name: 'about' }.
- Back buttons: `<PageHeader title=… back={() => history.back()} />` on sub-pages.

## UI kit (src/ui/kit.tsx) — use these, don't re-invent
Button({variant?: 'default'|'primary'|'danger'|'danger-solid'|'ghost', small?, block?, busy?, icon?: IconName, ...button props})
IconButton({icon, label, size?, ...button props})          PageHeader({title, back?, actions?})
Section({title?, footer?, children})   List({children})   Row({title, subtitle?, leading?, trailing?, onClick?, href?, chevron?, danger?})
EmptyState({icon, title, children?, action?})   Banner({kind?: 'info'|'warn'|'danger'|'ok', children, onDismiss?, action?})
ProgressBar({value: number|null (0…1, null = indeterminate), label?})   Spinner({label?})   VerdictBadge({verdict})
Field({label, hint?, error?, children: (id) => ReactNode})   ← render prop gives the input id:
   <Field label="Name">{(id) => <input id={id} className="input" value={v} onChange={…} />}</Field>
Toggle({checked, onChange, label, disabled?})   Segmented({value, options: {value,label}[], onChange, label})
Sheet({title, onClose, children, footer?, persistent?})   ← modal; footer holds the buttons
useFeedback() → { confirm({title, message?, confirmLabel, destructive?, cancelLabel?}): Promise<boolean>,
                  alert(title, message?): Promise<void>, toast(text): void }
copyText(text): Promise<boolean>   formatDuration(ms)   formatDate(epochMs)   cx(...classNames)
Icons: <Icon name="…" size={20} /> from src/ui/icons.tsx. IconName = chat cpu settings plus send stop image mic copy
flag trash refresh chevronRight chevronDown back close lock shield server download pause play search check alert info
user sparkles gauge edit more fingerprint upload external delete.
Helpers from core: formatBytes(n) and verdictLabel from src/core/models/memoryFit.ts.

## CSS classes available (styles.css)
Layout: page, page-narrow, page-header, stack, row, spacer, muted, faint, small, mono, wrap-anywhere.
Controls: input, textarea, select, field-hint, field-error. Cards: card, card-pad, badge, badge-ok/-warn/-danger/-accent.
Chat: chat, chat-scroll, chat-inner, msg, msg-user, msg-ai, bubble, msg-meta, msg-actions, reasoning, codeblock (with
.lang and .icon-btn inside), inline-code, msg-images, typing (3 <i/>), composer, composer-inner, composer-box,
send-btn, pending-images (.thumb > img + button), model-chip, ai-note.
Screen skeleton:
  <>
    <PageHeader title="Servers" back={() => history.back()} actions={…} />
    <div className="page"><div className="page-narrow stack">…</div></div>
  </>

## Rules
- Every destructive action (delete, reset, cancel download, remove token) awaits `confirm({ destructive: true, … })`.
- Every store call that can throw is wrapped in try/catch and the message shown (Banner, field error or alert).
- Never render HTML from strings (no dangerouslySetInnerHTML). Model output is plain text rendered as React nodes.
- External links: `target="_blank" rel="noopener noreferrer"`. Never add analytics, fonts or remote images.
- Secrets (tokens, API keys) use `<input type="password" autoComplete="off">` and are never shown after saving.
- Exported component names and file paths must match the task exactly (Shell.tsx imports them).
