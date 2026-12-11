# LESSONS (persistent memory — mistakes already made; never repeat them)

Carried over from the iPhone version of this project (same model, same reviewer). Each entry: the mistake → the rule.

- L1. Calling helpers or store methods that don't exist. → Only use APIs that appear in the context files or that you
  define in the same output. Read the store's class before calling it; match names and argument order exactly.
- L2. Skipping a security step (e.g. unlocking without the passcode, saving without validation). → Security flows
  always go through the store methods given; never shortcut them in the UI.
- L3. Destructive actions without confirmation. → `if (!(await confirm({ …, destructive: true }))) return;` first.
- L4. Saving secrets under the wrong id / losing edits. → When editing an existing item pass its id to the save method.
- L5. Stale state: copying store state into useState and never updating it. → Read with useObservable every render.
- L6. Importing files that don't exist or from wrong relative paths. → Count directory depth: a file in
  src/ui/settings/ imports '../kit', '../hooks', '../icons', '../router', '../../app/…', '../../core/…'.
- L7. "Load if needed" logic that skips the first load (`if (loaded && loaded !== wanted)`). → Handle the
  nothing-loaded case.
- L8. Calling a state-changing function during render. → Only in event handlers or useEffect.
- L9. When asked to rewrite with a new approach, remove the old code completely.
- L10. Tests/fixtures that re-implement the logic under test. → Exercise the real code.
- L11. Opening a system file picker can hide the page on phones, which triggers auto-lock and loses the file. →
  Immediately before `fileInputRef.current?.click()` call `app.lock.expectExternalUI()` (`const app = useApp()`
  from the hooks module).
- L12. (W01) An `<input value={x}>` without `onChange` is read-only in React — the user can't type. → Every controlled
  input has local state + onChange; commit to the store on blur/submit if needed.
- L13. (W01) Components are NAMED exports (`export function X`). Import them as `import { X } from './X'`, never as
  default imports.
- L14. (W01) Unused imports/variables fail the build (noUnusedLocals). Import only what you use.
- L15. (W01) Don't hide the primary action when data already exists (e.g. token saved → still allow replacing it).
  Forms in sheets: wrap fields in <form onSubmit> so Enter submits; apply the same input filtering to the
  confirmation field as to the main field.
- L16. (W03) Button variants are a prop: `<Button variant="primary">`, `variant="danger"` — never `<Button primary>`
  or `<Button danger>`. Banner has no `style` prop. Read the kit signatures in CONVENTIONS.
- L17. (W03/W04) Store METHODS live on the store object, not on the useObservable snapshot:
  `session.downloads.progress(id)`, `session.registry.serverName(id)` — never `dl.progress` / `reg.serverName`.
  There is no `toast` on any store: `const { toast } = useFeedback()`.
- L18. (W04) Never call hooks after an early `return` (rules of hooks). If a record may be missing, render an inner
  component that receives the record as a prop.
- L19. (W04) NEVER use `location.reload()` for "Try again": reloading drops the encryption key and locks the app.
  Retry by bumping a state counter that is in the effect's dependency list.
- L20. (W03) A button that "adds a file" must render the hidden <input type="file"> and click it; setting state
  alone does nothing.
- L21. (W05) Errors must reach the user. Never `catch (e) { /* ignored */ }`; show alert/Banner. Show
  per-provider errors even when that provider has zero models (that's exactly the failing case).
- L22. (W05) Never write to a store's state from the UI (`store.set(...)` is protected). Call a store method; if none
  exists, say so in <<<NOTES>>>.
- L23. (W04) With thinking on, you once spent the whole budget reasoning and emitted no files. Keep reasoning short
  and ALWAYS emit the files.
- L24. (W06) When replacing a file, you changed typographic apostrophes (’) to straight ones (') in untouched lines.
  Copy unchanged lines byte-for-byte, and keep ’ in user-facing text you write.
