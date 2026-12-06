# W02 — Servers and Pals screens

Create exactly:
- `src/ui/settings/ServersScreen.tsx` → `export function ServersScreen()`
- `src/ui/settings/ServerEditorSheet.tsx` → `export function ServerEditorSheet({ server, onClose }: { server: ServerRecord | null; onClose: () => void })`
- `src/ui/settings/PalsScreen.tsx` → `export function PalsScreen()`
- `src/ui/settings/PalEditorSheet.tsx` → `export function PalEditorSheet({ pal, onClose }: { pal: Pal | null; onClose: () => void })`

Types: `import type { ServerRecord, Pal } from '../../app/records'`; `import type { ServerInput } from '../../app/registry'`.

## ServersScreen
`const session = useSession(); const reg = useObservable(session.registry);`
PageHeader "Servers" with back and an actions IconButton plus (label "Add server") → editor with server=null.
Intro Banner (info): "Connect your own Ollama or OpenAI-compatible server (for example vLLM). Browsers require HTTPS
for servers that aren’t on this computer, and the server must allow this site in its CORS settings." followed by a
<details><summary>How to allow this site</summary> with two code lines in <pre>:
`OLLAMA_ORIGINS=${location.origin} ollama serve` and `vllm serve <model> --allowed-origins '["${location.origin}"]'`.
If reg.servers is empty → EmptyState icon server, title "No servers yet", text "Homeroom works fully offline with
on-device models. Add a server to use bigger models you host yourself.", action Button primary "Add server".
Else a List: each server Row: leading Icon server; title = name; subtitle = `${kind === 'ollama' ? 'Ollama' : 'vLLM / OpenAI-compatible'} · ${baseURL}`
plus, if `reg.errors[server.id]`, a second line in danger colour with that error; trailing Toggle (enabled →
`session.registry.setEnabled(id, v)`) and IconButton edit → editor. Count of models per server:
`reg.models.filter(m => m.providerId === s.id).length` shown as badge "N models" when enabled and no error.
Footer button "Refresh" (icon refresh, busy while reg.refreshing) → `session.registry.refresh()`.

## ServerEditorSheet
Title: server ? 'Edit server' : 'Add server'. Local state initialised from `server` (or defaults: name '', baseURL '',
kind 'ollama', auth 'none', enabled true, secrets {}). Fields:
- "Name" (placeholder "Home server")
- Segmented "Type": ollama 'Ollama' / openai 'vLLM / OpenAI'
- "Address" input type url, placeholder kind==='ollama' ? 'https://ollama.example.com' : 'https://vllm.example.com', hint
  "Use https://. Plain http:// works only for localhost."
- Segmented "Authentication": none 'None' / bearer 'API key' / cloudflareAccess 'Cloudflare Access'
- auth === 'bearer': password field "API key / bearer token" → secrets.bearerToken
- auth === 'cloudflareAccess': "Client ID" (text) and "Client secret" (password) → secrets.cfAccessClientId / cfAccessClientSecret
- Hint under auth: "Credentials are stored encrypted in this browser and sent only to this server."
Build `const input: ServerInput = { name, baseURL, kind, auth, enabled, secrets }`.
Buttons (footer): if server → "Delete" danger (confirm destructive 'Delete server?' → `session.registry.deleteServer(server.id)` → onClose);
"Test connection" (busy) → `const n = await session.registry.test(input)` → show ok Banner `Connected. ${n} models found.`;
"Save" primary (busy) → `await session.registry.saveServer(input, server?.id)` → toast('Server saved') → onClose().
Errors from test/save are shown in a danger Banner inside the sheet (keep the sheet open).

## PalsScreen
`const session = useSession(); const { pals } = useObservable(session.pals);`
PageHeader "Pals" with back + IconButton plus "New pal". Intro text: "Pals are reusable personas: a name, an emoji
and instructions that start every chat with them."
Empty → EmptyState icon sparkles "No pals yet" with action "Create a pal".
Each pal Row: leading <span style={{fontSize:24}}>{emoji}</span>, title name, subtitle first 80 chars of systemPrompt;
trailing Button small "Chat" → `const c = await session.conversations.create({ palId: pal.id, modelKey: pal.defaultModelKey }); navigate({ name: 'chat', id: c.id })`;
and IconButton edit → editor.

## PalEditorSheet
Fields: "Emoji" (input maxLength 4, style width 80), "Name", "Instructions" (textarea rows 6, placeholder
"You are a patient tutor who explains things step by step…"), "Preferred model" select: option '' "Use the chat’s
model", then every `useObservable(session.registry).models` entry (value key, label
`${displayName} — ${session.registry.serverName(providerId)}`).
Save → `await session.pals.save({ name, emoji, systemPrompt, defaultModelKey: model || null }, pal?.id)`; errors in a
danger Banner. If editing: Delete (confirm destructive) → `session.pals.delete(pal.id)`.
