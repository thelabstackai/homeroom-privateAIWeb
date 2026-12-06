import { useEffect, useState } from 'react';
import { useSession } from '../hooks';
import { PageHeader, Spinner, Banner, List, Row, EmptyState, VerdictBadge, Toggle, Button } from '../kit';
import { requestFromHF, type DownloadRequest } from '../../core/models/localModel';
import { estimateMemory, formatBytes } from '../../core/models/memoryFit';
import type { HFRepoDetail } from '../../core/models/hf';
import { DownloadSheet } from './DownloadSheet';

export function HFRepoScreen({ repo }: { repo: string }) {
  const session = useSession();
  const [detail, setDetail] = useState<HFRepoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [request, setRequest] = useState<DownloadRequest | null>(null);
  const [includeProjector, setIncludeProjector] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setBusy(true);
    const controller = new AbortController();
    void session.hf.repoDetail(repo, controller.signal)
      .then((d) => { setDetail(d); setBusy(false); })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : String(e)); setBusy(false); });
    return () => controller.abort();
  }, [repo, session.hf, attempt]);

  const modelFiles = detail?.files.filter(f => !f.isProjector && !f.isSplitPart).sort((a, b) => a.size - b.size) ?? [];
  const projector = detail?.files.filter(f => f.isProjector).sort((a, b) => a.size - b.size)[0];

  return (
    <>
      <PageHeader title={repo} back={() => history.back()} />
      <div className="page"><div className="page-narrow stack">
        {busy && <Spinner label="Loading repo" />}
        {error && (
          <Banner kind="danger" action={<Button small onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>{error}</Banner>
        )}
        {detail && !busy && (
          <>
            <div className="card card-pad">
              <div className="small muted">{detail.summary.downloads.toLocaleString()} downloads · {detail.licenseName ? 'License:' : 'License unknown'}</div>
              {detail.licenseName && (
                detail.licenseURL
                  ? <a href={detail.licenseURL} target="_blank" rel="noopener noreferrer" className="small muted wrap-anywhere">{detail.licenseName}</a>
                  : <span className="small muted">{detail.licenseName}</span>
              )}
            </div>
            {detail.summary.gated && (
              <Banner kind="warn">
                This model is gated. Accept its license on huggingface.co, then add your Hugging Face token in Settings.
                {' '}
                <a href={`https://huggingface.co/${repo}`} target="_blank" rel="noopener noreferrer">Open on huggingface.co</a>
              </Banner>
            )}
            {projector && (
              <List>
                <Row title="Include vision projector" subtitle={`Lets the model read images · ${formatBytes(projector.size)}`}
                  trailing={<Toggle checked={includeProjector} onChange={setIncludeProjector} label="Include vision projector" />} />
              </List>
            )}
            {modelFiles.length === 0 ? (
              <EmptyState icon="download" title="No downloadable GGUF files">Split or unusual files aren’t supported yet.</EmptyState>
            ) : (
              <List>{modelFiles.map((f) => {
                const sizeForEstimate = includeProjector && projector ? projector.size : 0;
                const est = estimateMemory(f.size, sizeForEstimate, 4096, session.device.memoryGB);
                return (
                  <Row
                    key={f.path}
                    title={f.path.split('/').pop() ?? f.path}
                    subtitle={`${f.quantization ?? ''} · ${formatBytes(f.size)}`}
                    trailing={<VerdictBadge verdict={est.verdict} />}
                    chevron
                    onClick={() => setRequest(requestFromHF(detail, f, includeProjector ? projector : undefined))}
                  />
                );
              })}</List>
            )}
          </>
        )}
      </div></div>
      {request && <DownloadSheet request={request} onClose={() => setRequest(null)} />}
    </>
  );
}
