import { useState, useEffect, useRef } from 'react';
import { useApp, useObservable, useSession } from '../hooks';
import { Button, IconButton, PageHeader, Segmented, Banner, EmptyState, ProgressBar, VerdictBadge, List, Row, Spinner, useFeedback } from '../kit';
import type { ReactNode } from 'react';
import { Icon } from '../icons';
import { href, navigate } from '../router';
import { catalog, sortedForDevice, totalBytes } from '../../core/models/catalog';
import { requestFromCatalog, totalModelBytes, plannedContext } from '../../core/models/localModel';
import type { DownloadRequest, LocalModelRecord } from '../../core/models/localModel';
import { estimateMemory, formatBytes } from '../../core/models/memoryFit';
import type { HFModelSummary } from '../../core/models/hf';
import { DownloadSheet } from './DownloadSheet';
import { ModelSettingsSheet } from './ModelSettingsSheet';

export function ModelsScreen({ tab }: { tab: 'downloaded' | 'recommended' | 'huggingFace' }) {
  const [download, setDownload] = useState<DownloadRequest | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const app = useApp();
  const session = useSession();
  const lib = useObservable(session.library);
  const dl = useObservable(session.downloads);
  const { confirm, alert } = useFeedback();

  useEffect(() => { void session.downloads.refreshFreeSpace(); }, [session]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectorInputRef = useRef<HTMLInputElement>(null);
  const [projectorTargetId, setProjectorTargetId] = useState<string | null>(null);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const record = await session.library.importModel(file);
      const verdict = session.library.estimate(record).verdict;
      if (verdict === 'wontFit') {
        await alert('Imported', `${record.name} was imported, but it’s too large to run on this device.`);
      }
    } catch (err) {
      await alert('Import failed', err instanceof Error ? err.message : String(err));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleProjectorChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !projectorTargetId) return;
    try {
      await session.library.attachProjector(projectorTargetId, file);
    } catch (err) {
      await alert('Error', err instanceof Error ? err.message : String(err));
    } finally {
      if (e.target) e.target.value = '';
      setProjectorTargetId(null);
    }
  };

  const handleCancelDownload = async (record: LocalModelRecord) => {
    if (!(await confirm({ title: 'Cancel download?', message: 'The partial file will be deleted.', destructive: true, confirmLabel: 'Cancel download', cancelLabel: 'Keep downloading' }))) return;
    try {
      await session.downloads.cancel(record.id);
    } catch (err) {
      await alert('Error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (record: LocalModelRecord) => {
    if (!(await confirm({ title: `Delete ${record.name}?`, message: `This frees ${formatBytes(totalModelBytes(record))}.`, destructive: true, confirmLabel: 'Delete' }))) return;
    try {
      await session.library.delete(record.id);
    } catch (err) {
      await alert('Error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoad = async (id: string) => {
    try {
      await session.library.load(id);
    } catch (err) {
      await alert("Couldn’t load the model", err instanceof Error ? err.message : String(err));
    }
  };

  const handleChat = async (id: string) => {
    try {
      const c = await session.conversations.create({ modelKey: `local::${id}` });
      navigate({ name: 'chat', id: c.id });
    } catch (err) {
      await alert('Error', err instanceof Error ? err.message : String(err));
    }
  };

  const [hfQuery, setHfQuery] = useState('');
  const [hfResults, setHfResults] = useState<HFModelSummary[]>([]);
  const [hfError, setHfError] = useState<string | null>(null);
  const [hfSearching, setHfSearching] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const q = hfQuery.trim();
    if (q.length < 2) {
      setHfResults([]);
      setHfError(null);
      setHfSearching(false);
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setHfSearching(true);
      setHfError(null);
      try {
        const results = await session.hf.search(q, controller.signal);
        if (!controller.signal.aborted) setHfResults(results);
      } catch (err) {
        if (!controller.signal.aborted) {
          setHfError(err instanceof Error ? err.message : 'Search failed.');
        }
      } finally {
        if (!controller.signal.aborted) setHfSearching(false);
      }
    }, 400);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [hfQuery, session.hf]);

  const renderDownloaded = () => (
    <>
      {lib.banner && <Banner kind="info" onDismiss={() => session.library.dismissBanner()}>{lib.banner}</Banner>}
      {lib.importProgress !== null && (
        <div className="card card-pad">
          <div>Importing…</div>
          <ProgressBar value={lib.importProgress} />
        </div>
      )}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="faint">{lib.models.length} models · {formatBytes(session.library.storageBytes())}{dl.freeBytes !== null ? ` · ${formatBytes(dl.freeBytes)} free` : ''}</span>
        <Button small icon="upload" onClick={() => { app.lock.expectExternalUI(); fileInputRef.current?.click(); }}>Import .gguf</Button>
      </div>
      <input ref={fileInputRef} type="file" accept=".gguf" style={{ display: 'none' }} onChange={(e) => void handleImport(e)} />
      <input ref={projectorInputRef} type="file" accept=".gguf" style={{ display: 'none' }} onChange={(e) => void handleProjectorChange(e)} />
      {lib.models.length === 0 && (
        <EmptyState icon="cpu" title="No models yet" action={<Button variant="primary" onClick={() => navigate({ name: 'models', tab: 'recommended' })}>Browse recommended</Button>}>
          Download a recommended model to chat offline, right in your browser.
        </EmptyState>
      )}
      <div className="stack" style={{ gap: 8 }}>
        {lib.models.map((record) => (
          <div key={record.id} className="card card-pad stack" style={{ gap: 8 }}>
            <CardTitle title={record.name}>
              {record.quantization && <span className="badge">{record.quantization}</span>}
              {record.mmproj && <span className="badge badge-accent">Vision</span>}
              {lib.loadedId === record.id && <span className="badge badge-ok">Loaded</span>}
              {record.status === 'ready' && <VerdictBadge verdict={session.library.estimate(record).verdict} />}
            </CardTitle>
            <div className="faint">{formatBytes(totalModelBytes(record))} · context {record.settings.contextLength}{record.repo ? ` · ${record.repo}` : ''}</div>
            {(record.status === 'downloading' || record.status === 'failed') && dl.jobs.filter(j => j.recordId === record.id).map(job => (
              <div key={job.key} className="stack" style={{ gap: 4 }}>
                <div className="row">
                  <span>{job.part === 'mmproj' ? 'Vision projector' : 'Model'}</span>
                  <span className="faint">{formatBytes(job.received)} of {formatBytes(job.total)}</span>
                  {job.state === 'downloading' && <span className="faint">{formatBytes(job.speed)}/s</span>}
                  <span>{job.state === 'queued' ? 'Waiting' : job.state === 'paused' ? 'Paused' : job.state === 'failed' ? 'Failed' : ''}</span>
                </div>
                <ProgressBar value={job.total ? job.received / job.total : null} />
                {job.error && <div className="field-error">{job.error}</div>}
                <div className="row" style={{ gap: 4 }}>
                  {job.state === 'downloading' && <IconButton icon="pause" label="Pause" onClick={() => session.downloads.pause(job.key)} />}
                  {job.state === 'paused' && <IconButton icon="play" label="Resume" onClick={() => session.downloads.resume(job.key)} />}
                  {job.state === 'failed' && <Button small onClick={() => session.downloads.retry(job.key)}>Retry</Button>}
                  <Button small variant="danger" onClick={() => void handleCancelDownload(record)}>Cancel</Button>
                </div>
              </div>
            ))}
            {record.status === 'failed' && dl.jobs.filter(j => j.recordId === record.id).length === 0 && (
              <>
                <div className="field-error">{record.error}</div>
                <Button small variant="danger" onClick={() => void handleDelete(record)}>Remove</Button>
              </>
            )}
            {record.status === 'ready' && (
              <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                {lib.loadedId === record.id ? (
                  <Button small onClick={() => void session.library.unload()}>Unload</Button>
                ) : lib.loadingId === record.id ? (
                  <Button small busy>Loading…</Button>
                ) : (
                  <Button small variant="primary" onClick={() => void handleLoad(record.id)}>Load</Button>
                )}
                <Button small onClick={() => void handleChat(record.id)}>Chat</Button>
                <IconButton icon="settings" label="Model settings" onClick={() => setSettingsFor(record.id)} />
                {!record.mmproj && <IconButton icon="image" label="Add vision projector" onClick={() => { setProjectorTargetId(record.id); app.lock.expectExternalUI(); projectorInputRef.current?.click(); }} />}
                <IconButton icon="trash" label="Delete" onClick={() => void handleDelete(record)} />
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );

  const renderRecommended = () => {
    const models = sortedForDevice(catalog, session.device.memoryGB);
    return (
      <>
        <div className="faint">Sorted for this device ({session.device.memoryGB} GB memory{session.device.memoryIsEstimate ? ', estimated' : ''}). You can set your device’s memory in Settings.</div>
        <div className="stack" style={{ gap: 8 }}>
          {models.map((m) => {
            const existing = lib.models.find(r => r.catalogId === m.id);
            const verdict = estimateMemory(m.sizeBytes, m.mmproj?.sizeBytes ?? 0, plannedContext({ trainedContext: m.contextLength }), session.device.memoryGB);
            return (
              <div key={m.id} className="card card-pad stack" style={{ gap: 8 }}>
                <CardTitle title={m.name}>
                  <span className="badge">{m.parameterSize}</span>
                  <span className="badge">{m.quantization}</span>
                  {m.mmproj && <span className="badge badge-accent">Vision</span>}
                </CardTitle>
                <div className="muted">{m.description}</div>
                <div className="faint">{formatBytes(totalBytes(m))} · {m.license.name}</div>
                <div className="row" style={{ gap: 8 }}>
                  <VerdictBadge verdict={verdict.verdict} />
                  <span className="faint">{verdict.explanation}</span>
                </div>
                {existing ? (
                  existing.status === 'ready' ? (
                    <span className="badge badge-ok">Downloaded</span>
                  ) : dl.jobs.some(j => j.recordId === existing.id) ? (
                    <div className="stack" style={{ gap: 4 }}>
                      <span className="faint">Downloading…</span>
                      <ProgressBar value={session.downloads.progress(existing.id)} />
                    </div>
                  ) : (
                    <Button small variant="primary" icon="download" disabled={verdict.verdict === 'wontFit'} onClick={() => setDownload(requestFromCatalog(m))}>Download</Button>
                  )
                ) : (
                  <Button small variant="primary" icon="download" disabled={verdict.verdict === 'wontFit'} onClick={() => setDownload(requestFromCatalog(m))}>Download</Button>
                )}
              </div>
            );
          })}
        </div>
      </>
    );
  };

  const renderHuggingFace = () => (
    <>
      <div className="row" style={{ gap: 8 }}>
        <Icon name="search" size={18} className="faint" />
        <input type="search" placeholder="Search GGUF models, e.g. qwen 1.5b" className="input" style={{ flex: 1 }} value={hfQuery} onChange={(e) => setHfQuery(e.target.value)} />
      </div>
      {hfSearching && <Spinner label="Searching Hugging Face…" />}
      {hfError && <Banner kind="danger" onDismiss={() => setHfError(null)}>{hfError}</Banner>}
      {!hfSearching && !hfError && hfQuery.trim().length >= 2 && hfResults.length === 0 && (
        <div className="muted">No GGUF models found for “{hfQuery.trim()}”.</div>
      )}
      {hfResults.length > 0 && (
        <List>
          {hfResults.map((r) => (
            <Row key={r.id} title={r.id} subtitle={`${r.downloads.toLocaleString()} downloads · ${r.likes} likes${r.gated ? ' · Gated' : ''}`} href={href({ name: 'hfRepo', repo: r.id })} chevron />
          ))}
        </List>
      )}
      <div className="faint">Search results come from huggingface.co. Models are made by third parties; check each license.</div>
    </>
  );

  return (
    <>
      <PageHeader title="Models" />
      <div className="page"><div className="page-narrow stack">
        <Segmented label="Models source" value={tab} options={[
          { value: 'downloaded', label: 'Downloaded' },
          { value: 'recommended', label: 'Recommended' },
          { value: 'huggingFace', label: 'Hugging Face' },
        ]} onChange={(v) => navigate({ name: 'models', tab: v }, true)} />
        {tab === 'downloaded' && renderDownloaded()}
        {tab === 'recommended' && renderRecommended()}
        {tab === 'huggingFace' && renderHuggingFace()}
      </div></div>
      {download && <DownloadSheet request={download} onClose={() => setDownload(null)} />}
      {settingsFor && <ModelSettingsSheet modelId={settingsFor} onClose={() => setSettingsFor(null)} />}
    </>
  );
}

function CardTitle({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
      <h3 style={{ marginRight: 4 }}>{title}</h3>
      {children}
    </div>
  );
}
