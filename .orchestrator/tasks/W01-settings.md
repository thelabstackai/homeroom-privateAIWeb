# W01 — Settings, Privacy and About screens

Create exactly these files:
- `src/ui/settings/SettingsScreen.tsx` → `export function SettingsScreen()`
- `src/ui/settings/ChangePasscodeSheet.tsx` → `export function ChangePasscodeSheet({ onClose }: { onClose: () => void })`
- `src/ui/settings/HFTokenSheet.tsx` → `export function HFTokenSheet({ onClose }: { onClose: () => void })`
- `src/ui/settings/PrivacyScreen.tsx` → `export function PrivacyScreen()`
- `src/ui/settings/AboutScreen.tsx` → `export function AboutScreen()`

Imports you will need (paths from src/ui/settings/): `useApp, useObservable, useSession` from '../hooks';
kit components from '../kit'; `Icon` from '../icons'; `href, navigate` from '../router'; `AppInfo` from '../appInfo';
`RELOCK_OPTIONS` from '../../app/records'; `validatePasscode, type PasscodeKind` from '../../core/security';
`formatBytes` from '../../core/models/memoryFit'.

## SettingsScreen
`const app = useApp(); const session = useSession(); const lock = useObservable(app.lock);`
`const settings = useObservable(session.settings); const { hasToken } = useObservable(session.hfToken);`
`const library = useObservable(session.library); const downloads = useObservable(session.downloads);`
On mount: `void session.downloads.refreshFreeSpace()`.
Header `<PageHeader title="Settings" />` (no back). Body sections, in order:

1. **Profile** — Field "Name" with an input bound to local state initialised from settings.displayName; on blur
   (and on Enter) call `session.settings.update({ displayName })`. Footer: "Stored only in this browser."
2. **Security**
   - Row "Change passcode" (chevron) → opens ChangePasscodeSheet.
   - If `lock.biometricAvailable`: Row "Biometric unlock" with trailing Toggle(checked=lock.biometricEnabled).
     Turning on: `await app.lock.enableBiometric()` (catch → alert('Couldn’t turn on biometrics', message)).
     Turning off: `await app.lock.disableBiometric()`.
   - Row "Auto-lock" with a trailing `<select className="select">` (width auto) of RELOCK_OPTIONS (value = seconds,
     label = label) bound to settings.relockTimeout → `session.settings.update({ relockTimeout: Number(v) })`.
   - Row "Lock now" (onClick → `app.lock.lock()`), leading Icon lock.
   Footer: "Your data is encrypted with a key derived from your passcode. Homeroom locks when you leave the tab, after the delay above."
3. **Models and servers** — Rows with chevron and href: "Servers" (href({name:'servers'}), sub "Your Ollama or vLLM servers"),
   "Pals" (href({name:'pals'})), "Benchmark" (href({name:'benchmark'})), and "Hugging Face token" (onClick opens
   HFTokenSheet; subtitle hasToken ? 'Saved' : 'Optional — for gated models').
4. **Chat** — Rows with trailing Toggle: "Show reasoning" (settings.showReasoning), "Enter sends message"
   (settings.enterToSend; subtitle "Shift+Enter adds a new line"). Row "Appearance" with trailing Segmented
   (system/light/dark → 'System'/'Light'/'Dark') bound to settings.theme.
5. **On-device models**
   - Row "Device memory" with trailing `<input className="input" type="number" min=1 max=512 step=1 style={{width:96}}>`
     whose placeholder is `${session.device.memoryGB}` and value is settings.memoryOverrideGB ?? ''. On blur:
     empty → update({ memoryOverrideGB: null }), else update({ memoryOverrideGB: Number(value) }).
     Subtitle: settings.memoryOverrideGB ? 'Set by you' : 'Browser estimate — browsers hide the exact amount'.
   - Row "Unload model when idle" with trailing select: 0 'Never', 1 '1 minute', 5 '5 minutes', 15 '15 minutes',
     30 '30 minutes' bound to settings.autoUnloadMinutes.
   - Row "Storage used by models": trailing text `formatBytes(session.library.storageBytes())` plus, if
     downloads.freeBytes !== null, subtitle `${formatBytes(downloads.freeBytes)} available to this site`.
     (Read `library` via useObservable so it re-renders; the value comes from the method.)
6. **Data**
   - Row "Delete all chats" (danger) → confirm({ title: 'Delete all chats?', message: 'This permanently deletes every
     conversation in this browser.', confirmLabel: 'Delete all', destructive: true }) → `await session.conversations.deleteAll()` → toast('Chats deleted').
   - Row "Reset Homeroom" (danger) → confirm({ title: 'Reset Homeroom?', message: 'This erases your passcode, chats,
     servers, tokens, settings and downloaded models from this browser. It can’t be undone.', confirmLabel: 'Erase everything',
     destructive: true }) → `await app.reset()`.
7. **About** — Rows with chevron: "Privacy" (href privacy), "About and acknowledgements" (href about); Row
   "Contact support" as `<a>`… use Row href={AppInfo.supportURL()}; Row "Privacy policy" (href AppInfo.privacyPolicyURL,
   trailing Icon external). Footer: `${AppInfo.name} ${AppInfo.version}`.

Every async handler: try/catch → `alert('Something went wrong', message)`.

## ChangePasscodeSheet
Sheet title "Change passcode". Fields: "Current passcode" (password), Segmented kind (numeric '6+ digits' /
alphanumeric 'Password'; initial = lock.passcodeKind), "New passcode", "Confirm new passcode" (password,
autoComplete new-password; inputMode numeric when kind numeric, strip non-digits for numeric).
Save button (primary, busy): `const problem = validatePasscode(next, confirmation, kind)` → show as field error and stop;
else `await app.lock.changePasscode(current, next, kind)`; on error show the message in a Banner kind danger;
on success `toast('Passcode changed')` and onClose(). Footer: Cancel + Save.

## HFTokenSheet
Explains: "A Hugging Face access token lets you download gated models (for example Llama or Gemma) after you accept
their license on huggingface.co. It is stored encrypted in this browser and sent only to huggingface.co."
Link "Create a read token" → https://huggingface.co/settings/tokens (external). Password input "Access token"
(placeholder "hf_…"). Buttons: "Verify and save" (primary, busy; disabled when empty) →
`const user = await session.hf.whoAmI(token.trim()); await session.hfToken.save(token.trim()); toast(\`Signed in as ${user}\`); onClose()`;
errors in a danger Banner. If `hasToken`: show a "Remove token" danger button → confirm → `await session.hfToken.save(null)` → onClose().

## PrivacyScreen
PageHeader "Privacy" with back. Static content in cards (h3 + paragraphs/ul), exactly these points:
- "No accounts, no tracking" — Homeroom has no sign-up, no analytics, no ads and no third-party scripts. The developer never receives your data.
- "Encrypted in this browser" — Chats, servers, tokens and settings are stored in this browser’s IndexedDB, encrypted with AES-256-GCM. The key is derived from your passcode (PBKDF2-SHA256, 310,000 iterations) and is only kept in memory while Homeroom is unlocked.
- "On-device models" — Models run inside your browser with llama.cpp (WebAssembly and WebGPU). Your messages never leave your device. Model files are stored in this site’s private storage.
- "Your own servers" — When you chat with a server you added, your messages go only to that server. Your passcode and profile are never sent to it.
- "Hugging Face" — Model searches and downloads go to huggingface.co. Your optional access token is sent only to huggingface.co.
- "Deleting your data" — Settings → Reset Homeroom erases everything. Clearing this site’s data in your browser does the same.
Then a link row to AppInfo.privacyPolicyURL (external).

## AboutScreen
PageHeader "About" with back. A card with the app name, version (AppInfo), one-line description
("Private AI chat: on-device models or your own server."). Section "Acknowledgements" with one card per component,
each showing name, license name, copyright line, and a <details><summary>License text</summary><pre style={{whiteSpace:'pre-wrap'}}>…</pre></details>
containing the full MIT license text below with the copyright line substituted:
- llama.cpp — MIT — "Copyright (c) 2023-2026 The ggml authors" — note: "On-device inference engine."
- wllama — MIT — "Copyright (c) 2024 Xuan Son NGUYEN" — note: "llama.cpp for WebAssembly."
- PocketPal AI — MIT — "Copyright (c) 2024 Asghar Ghorbani" — note: "Homeroom’s model management design is inspired by PocketPal AI. No code was copied."
- React — MIT — "Copyright (c) Meta Platforms, Inc. and affiliates." — note: "User interface library."
Put the MIT text in one constant (`const MIT = (copyright: string) => \`MIT License\n\n${copyright}\n\nPermission is hereby granted, …\``)
with the complete standard MIT wording (Permission is hereby granted, free of charge, … THE SOFTWARE IS PROVIDED "AS IS" … DEALINGS IN THE SOFTWARE.).
Below: "Models you download have their own licenses, shown before each download."
