# W04 — Hugging Face repo screen, download sheet, model settings sheet

Create exactly:
- `src/ui/models/HFRepoScreen.tsx` → `export function HFRepoScreen({ repo }: { repo: string })`
- `src/ui/models/DownloadSheet.tsx` → `export function DownloadSheet({ request, onClose }: { request: DownloadRequest; onClose: () => void })`
- `src/ui/models/ModelSettingsSheet.tsx` → `export function ModelSettingsSheet({ modelId, onClose }: { modelId: string; onClose: () => void })`

Imports: hooks '../hooks'; kit '../kit'; Icon '../icons'; `navigate` '../router';
`requestFromHF, requestBytes, plannedContext, DEFAULT_MODEL_SETTINGS, type DownloadRequest, type LocalModelSettings` ('../../core/models/localModel');
`estimateMemory, formatBytes` ('../../core/models/memoryFit'); `type HFRepoDetail, type HFFile` ('../../core/models/hf');
`DISK_RESERVE` ('../../app/downloads').

## HFRepoScreen
PageHeader title = repo, back. On mount (and when repo changes) load `session.hf.repoDetail(repo, signal)` with an
AbortController (cleanup aborts); show Spinner while loading; error → Banner danger + Button "Try again".
Content:
- card: repo, license (`detail.licenseName ?? 'Unknown license'`, link to detail.licenseURL if any, external),
  `detail.summary.gated` → Banner warn "This model is gated. Accept its license on huggingface.co, then add your
  Hugging Face token in Settings." with an external link to `https://huggingface.co/${repo}`.
- `const modelFiles = detail.files.filter(f => !f.isProjector && !f.isSplitPart).sort((a, b) => a.size - b.size)`;
  `const projector = detail.files.filter(f => f.isProjector).sort((a, b) => a.size - b.size)[0]`.
- If projector: Row with Toggle "Include vision projector" (default true) and subtitle formatBytes(projector.size).
- If modelFiles is empty: EmptyState "No downloadable GGUF files" ("Split or unusual files aren’t supported yet.").
- Each model file → Row: title = file name (last path segment), subtitle `${f.quantization ?? ''} · ${formatBytes(f.size)}`,
  trailing VerdictBadge of `estimateMemory(f.size, includeProjector && projector ? projector.size : 0, 4096, session.device.memoryGB).verdict`
  and Button small "Get" → setRequest(requestFromHF(detail, f, includeProjector ? projector : undefined)).
- When a request is set render `<DownloadSheet request={request} onClose={() => setRequest(null)} />`.

## DownloadSheet
`const session = useSession(); const dl = useObservable(session.downloads); const [agreed, setAgreed] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);`
On mount: `void session.downloads.refreshFreeSpace()`.
`const estimate = estimateMemory(request.file.sizeBytes, request.mmproj?.sizeBytes ?? 0, plannedContext(request), session.device.memoryGB);`
`const blocker = session.downloads.blocker(request, agreed);` (re-evaluated every render; dl state keeps it fresh)
Sheet title "Download model". Body:
- h3 request.name, muted request.description if any, repo (faint, mono).
- List rows: "Download size" → formatBytes(requestBytes(request)) (+ " (includes vision projector)" if request.mmproj);
  "Memory" → VerdictBadge(estimate.verdict) with subtitle estimate.explanation;
  "Storage available" → dl.freeBytes === null ? 'Unknown' : formatBytes(dl.freeBytes) (subtitle `Keeps ${formatBytes(DISK_RESERVE)} free`);
  "License" → request.licenseName ?? 'Unknown' with an external link to request.licenseURL when present.
- If request.gated: Banner warn "Gated model: you must accept its terms on huggingface.co and add your Hugging Face token in Settings, or the download will fail."
- If request.requiresAgreement: a label with checkbox "I have read and agree to the model license." bound to agreed.
- estimate.verdict === 'wontFit' → Banner danger "This model is too large for this device’s memory."
- Faint: "Models are third-party software and can produce inaccurate or offensive output. The file is checked with SHA-256 after download."
- error → Banner danger.
Footer: Cancel, and primary "Download" (busy, disabled when blocker !== null) →
`await session.downloads.start(request, agreed); toast('Download started'); onClose(); navigate({ name: 'models', tab: 'downloaded' })`;
catch → setError(message). When blocker is non-null and it's not the agreement message, show it as faint text above the footer.

## ModelSettingsSheet
`const session = useSession(); const lib = useObservable(session.library); const record = lib.models.find(m => m.id === modelId);`
If no record → render nothing (call onClose in an effect). Local state `s: LocalModelSettings` initialised from record.settings.
Sheet title `${record.name} settings`. Fields (numeric inputs use type number with min/max/step, parse with Number):
- "Context length" (512 … record.trainedContext ?? 32768, step 512); show below it the live memory verdict:
  `session.library.estimate(record, s.contextLength)` → VerdictBadge + explanation.
- "Max response tokens" (16 … 32768)
- "Temperature" (0 … 2 step 0.05), "Top P" (0 … 1 step 0.01), "Top K" (0 … 200), "Min P" (0 … 1 step 0.01),
  "Repeat penalty" (0.5 … 2 step 0.05)
- "GPU acceleration": Segmented auto 'Automatic' / cpu 'CPU only' mapping gpuLayers null ↔ 'auto', 0 ↔ 'cpu'.
- "CPU threads": select '' 'Automatic', 1…16 → threads null | number.
- "System prompt" textarea (value s.systemPrompt ?? '').
- <details><summary>Advanced: chat template</summary> textarea for chatTemplateOverride (hint "Jinja template. Leave empty to use the one in the model file.")</details>
Footer: "Reset to defaults" (sets s = { ...DEFAULT_MODEL_SETTINGS, contextLength: Math.min(record.trainedContext ?? 4096, 4096) }),
Cancel, Save (primary, busy) → `await session.library.saveSettings(modelId, s)`; toast('Settings saved'); onClose(). Errors → Banner.
Hint at top when the model is loaded: "Saving unloads the model; it reloads with the new settings on your next message."
