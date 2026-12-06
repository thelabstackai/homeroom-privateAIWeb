# W05 — Benchmark screen, chat list, model picker

Create exactly:
- `src/ui/settings/BenchmarkScreen.tsx` → `export function BenchmarkScreen()`
- `src/ui/chat/ChatListScreen.tsx` → `export function ChatListScreen()`
- `src/ui/chat/ModelPickerSheet.tsx` → `export function ModelPickerSheet({ selectedKey, onSelect, onClose }: { selectedKey: string | null; onSelect: (key: string) => void; onClose: () => void })`

## BenchmarkScreen (src/ui/settings/)
Imports: hooks '../hooks', kit '../kit', Icon '../icons', `BENCHMARK_PRESETS` from '../../app/benchmarks',
`formatBytes` from '../../core/models/memoryFit', `deviceLabel` from '../../core/models/device'.
`const session = useSession(); const bench = useObservable(session.benchmarks); const lib = useObservable(session.library);`
`const ready = lib.models.filter(m => m.status === 'ready');`
PageHeader "Benchmark" with back. Intro (muted): "Measures how fast on-device models run in this browser: prompt
processing and text generation, in tokens per second."
Device card: deviceLabel(session.device), `${session.device.cores} CPU threads`, WebGPU yes/no (+ gpuName),
crossOriginIsolated ? 'Multi-threading on' : 'Multi-threading off (the site isn’t cross-origin isolated)'.
Controls: select of ready models (state modelId, default first), Segmented of BENCHMARK_PRESETS labels (state index),
Button primary "Run benchmark" (disabled when no model or bench.runningModelId) →
`await session.benchmarks.run(modelId, BENCHMARK_PRESETS[i].config)`. While running: Spinner + bench.status + Button "Cancel" → `session.benchmarks.cancel()`.
bench.error → Banner danger. No ready models → EmptyState icon gauge "No downloaded models" with a link to models.
Results: List; each result Row title `${r.modelName}${r.quantization ? ' · ' + r.quantization : ''}`, subtitle
`${r.ppTokensPerSecond.toFixed(1)} t/s prompt · ${r.tgTokensPerSecond.toFixed(1)} t/s generation · ${r.usesGPU ? 'WebGPU' : 'CPU'} · ${r.threads} threads · load ${(r.loadMs/1000).toFixed(1)} s` +
(r.peakMemoryBytes ? ` · ${formatBytes(r.peakMemoryBytes)} memory` : '') and faint date `formatDate(r.date)` + r.device;
trailing IconButton trash → `session.benchmarks.delete(r.id)` (no confirm needed). Plus Button danger small "Clear all"
(confirm destructive) → `session.benchmarks.deleteAll()`.

## ChatListScreen (src/ui/chat/)
Imports: hooks '../hooks', kit '../kit', Icon '../icons', `href, navigate` '../router'.
`const session = useSession(); const { conversations } = useObservable(session.conversations); const { pals } = useObservable(session.pals); const settings = useObservable(session.settings); const reg = useObservable(session.registry);`
PageHeader title = settings.displayName ? `Hi, ${settings.displayName}` : 'Chats', actions: IconButton plus "New chat" →
`const c = await session.conversations.create({ modelKey: settings.defaultModelKey }); navigate({ name: 'chat', id: c.id })`.
Search input (local state) → `session.conversations.filtered(search)` (call the method during render with the
observed state; it's pure).
If reg.models.length === 0 → Banner info "No models yet. Download one under Models or add your own server." with
action links (a href) to models and servers.
If pals.length: Section "Pals" with a horizontal row of buttons (emoji + name) that create a chat with that pal
(`create({ palId: p.id, modelKey: p.defaultModelKey })`) and navigate.
Empty conversations → EmptyState icon chat "No chats yet" "Start a conversation. Everything stays in this browser."
with Button primary "New chat".
List of conversations: Row href = href({ name: 'chat', id }), title c.title, subtitle = formatDate(c.updatedAt) +
(pal ? ` · ${pal.emoji} ${pal.name}` : ''), trailing IconButton more → opens a small Sheet "Chat options" with
"Rename" (input + Save → `session.conversations.rename(id, title)`) and "Delete chat" (danger; confirm destructive
→ `session.deleteConversation(id)`). Clicking the IconButton must not follow the row link: render the Row WITHOUT
href and instead make the title area a separate <a>; simplest: use a `<div className="list-row">` containing
`<a href=… className="main" style={{textDecoration:'none', color:'inherit'}}>` (title + sub divs inside) and the IconButton.

## ModelPickerSheet (src/ui/chat/)
Imports: hooks '../hooks', kit '../kit', Icon '../icons', `href` '../router', `formatBytes` '../../core/models/memoryFit',
`LOCAL_PROVIDER_ID` from '../../app/registry'.
`const session = useSession(); const reg = useObservable(session.registry); const lib = useObservable(session.library);`
Sheet title "Choose a model"; header-ish row with Button small icon refresh "Refresh" (busy when reg.refreshing) → `session.registry.refresh()`.
Group `reg.models` by providerId, local first, then servers in reg.servers order. Group title = `session.registry.serverName(providerId)`.
Each model → a `button.list-row` (use Row with onClick) with title displayName; subtitle parts:
parameterSize, quantization, sizeBytes → formatBytes, 'Vision' if supportsVision, and for local models 'Loaded'
when `lib.loadedId === m.modelId`; trailing Icon check when `m.key === selectedKey`.
Click → onSelect(m.key); onClose().
For every server with an entry in reg.errors: a danger Banner `${serverName}: ${error}`.
No models at all → EmptyState icon cpu "No models available" with links: "Download a model" (href models
recommended) and "Add a server" (href servers) — clicking a link should also call onClose.
Footer faint: "On-device models run in this browser. Server models run on your server."
