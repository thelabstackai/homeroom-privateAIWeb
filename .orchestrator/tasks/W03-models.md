# W03 — Models screen (Downloaded | Recommended | Hugging Face search)

Create exactly `src/ui/models/ModelsScreen.tsx` → `export function ModelsScreen({ tab }: { tab: 'downloaded' | 'recommended' | 'huggingFace' })`.

It uses two components written in another task (import them; do NOT create them):
- `import { DownloadSheet } from './DownloadSheet'` → `<DownloadSheet request={DownloadRequest} onClose={() => void} />`
- `import { ModelSettingsSheet } from './ModelSettingsSheet'` → `<ModelSettingsSheet modelId={string} onClose={() => void} />`

Other imports: `useObservable, useSession` ('../hooks'); kit ('../kit'); Icon ('../icons'); `href, navigate` ('../router');
`catalog, sortedForDevice, totalBytes, type RecommendedModel` ('../../core/models/catalog');
`requestFromCatalog, totalModelBytes, plannedContext, type DownloadRequest, type LocalModelRecord` ('../../core/models/localModel');
`estimateMemory, formatBytes` ('../../core/models/memoryFit'); `type HFModelSummary` ('../../core/models/hf');
`type DownloadJob` ('../../app/downloads').

Layout: `<PageHeader title="Models" />` then `<div className="page"><div className="page-narrow stack">` with a
Segmented (label "Models source") of downloaded 'Downloaded' / recommended 'Recommended' / huggingFace 'Hugging Face';
onChange → `navigate({ name: 'models', tab: v }, true)`. Then the active tab's content. Local state:
`const [download, setDownload] = useState<DownloadRequest | null>(null)` and `const [settingsFor, setSettingsFor] = useState<string | null>(null)`;
render the sheets when non-null.

State reads: `const session = useSession(); const lib = useObservable(session.library); const dl = useObservable(session.downloads);`
On mount: `void session.downloads.refreshFreeSpace()`.

## Downloaded tab
- If `lib.banner` → Banner (info) with onDismiss `session.library.dismissBanner()`.
- If `lib.importProgress !== null` → card "Importing…" with ProgressBar(value).
- Header row: text `${lib.models.length} models · ${formatBytes(session.library.storageBytes())}` (+ ` · ${formatBytes(dl.freeBytes)} free` when known)
  and a Button small icon upload "Import .gguf" that clicks a hidden `<input type="file" accept=".gguf">`; on change
  → `await session.library.importModel(file)`; then if `session.library.estimate(record).verdict === 'wontFit'`
  alert('Imported', `${record.name} was imported, but it’s too large to run on this device.`). Errors → alert. Reset the input value.
- Empty (no models): EmptyState icon cpu "No models yet" — "Download a recommended model to chat offline, right in
  your browser." action Button primary "Browse recommended" → navigate({name:'models',tab:'recommended'}).
- Each record → a `card card-pad stack` (gap 8) containing:
  - row: title (h3) record.name + badges: quantization (badge), 'Vision' (badge-accent) when record.mmproj, 'Loaded' (badge-ok) when lib.loadedId === id,
    VerdictBadge(session.library.estimate(record).verdict) when status ready.
  - faint line: `${formatBytes(totalModelBytes(record))} · context ${record.settings.contextLength}` + (record.repo ? ` · ${record.repo}` : '').
  - status 'downloading' or 'failed': for each job of `dl.jobs.filter(j => j.recordId === record.id)`: a line with
    job.part === 'mmproj' ? 'Vision projector' : 'Model', `${formatBytes(job.received)} of ${formatBytes(job.total)}`,
    speed when downloading (`${formatBytes(job.speed)}/s`), state label (queued 'Waiting', paused 'Paused', failed 'Failed', downloading '' ),
    ProgressBar(job.total ? job.received / job.total : null), job.error in danger text, and buttons:
    downloading → IconButton pause (`session.downloads.pause(job.key)`); paused → IconButton play (`resume`);
    failed → Button small "Retry" (`retry`). Plus one Button small danger "Cancel" for the record →
    confirm destructive ('Cancel download?', 'The partial file will be deleted.') → `session.downloads.cancel(record.id)`.
    If status is 'failed' and there are no jobs, show record.error and the Cancel button labelled "Remove".
  - status 'ready': buttons row:
    - Loaded → Button "Unload" → `session.library.unload()`;
    - lib.loadingId === id → Button busy "Loading…";
    - else Button primary "Load" → `await session.library.load(id)` (errors → alert('Couldn’t load the model', message)).
    - Button "Chat" → `const c = await session.conversations.create({ modelKey: \`local::${id}\` }); navigate({ name: 'chat', id: c.id })`.
    - IconButton settings "Model settings" → setSettingsFor(id).
    - If !record.mmproj: IconButton image "Add vision projector" → hidden file input accept .gguf → `session.library.attachProjector(id, file)`.
    - IconButton trash "Delete" → confirm destructive (`Delete ${name}?`, `This frees ${formatBytes(totalModelBytes(record))}.`) → `session.library.delete(id)`.

## Recommended tab
`const models = sortedForDevice(catalog, session.device.memoryGB)`. Faint intro line:
`Sorted for this device (${session.device.memoryGB} GB memory${session.device.memoryIsEstimate ? ', estimated' : ''}). You can set your device’s memory in Settings.`
Each model → card with: name (h3) + badges parameterSize, quantization, 'Vision' if mmproj; description (muted);
faint `${formatBytes(totalBytes(m))} · ${m.license.name}`; verdict =
`estimateMemory(m.sizeBytes, m.mmproj?.sizeBytes ?? 0, plannedContext({ trainedContext: m.contextLength }), session.device.memoryGB)` → VerdictBadge + explanation (faint).
Existing record = `lib.models.find(r => r.catalogId === m.id)`: if ready → badge-ok "Downloaded"; if downloading →
"Downloading…" + ProgressBar(session.downloads.progress(r.id)); else Button primary icon download "Download"
(disabled when verdict wontFit) → setDownload(requestFromCatalog(m)).

## Hugging Face tab
Search input (type search, placeholder "Search GGUF models, e.g. qwen 1.5b") with Icon search. Debounce 400 ms in a
useEffect on the query: for queries with ≥ 2 trimmed chars create an AbortController, call
`session.hf.search(q, controller.signal)`, set results / error (ignore AbortError), cleanup aborts and clears the timer.
Show Spinner while searching, error Banner, "No GGUF models found for “q”." when empty.
Results → List of Rows (href = href({ name: 'hfRepo', repo: r.id }), chevron), title r.id, subtitle
`${r.downloads.toLocaleString()} downloads · ${r.likes} likes` + (r.gated ? ' · Gated' : '').
Footer faint: "Search results come from huggingface.co. Models are made by third parties; check each license."
