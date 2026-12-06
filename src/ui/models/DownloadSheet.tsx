import { useEffect, useState } from 'react';
import { useObservable, useSession } from '../hooks';
import { Sheet, List, Row, VerdictBadge, Banner, Button, useFeedback } from '../kit';
import { navigate } from '../router';
import { DISK_RESERVE } from '../../app/downloads';
import { requestBytes, plannedContext, type DownloadRequest } from '../../core/models/localModel';
import { estimateMemory, formatBytes } from '../../core/models/memoryFit';

export function DownloadSheet({ request, onClose }: { request: DownloadRequest; onClose: () => void }) {
  const session = useSession();
  const dl = useObservable(session.downloads);
  const { toast } = useFeedback();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void session.downloads.refreshFreeSpace(); }, [session.downloads]);

  const estimate = estimateMemory(request.file.sizeBytes, request.mmproj?.sizeBytes ?? 0, plannedContext(request), session.device.memoryGB);
  const blocker = session.downloads.blocker(request, agreed);

  return (
    <Sheet title="Download model" onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={blocker !== null} onClick={async () => {
            setBusy(true); setError(null);
            try {
              await session.downloads.start(request, agreed);
              toast('Download started');
              onClose();
              navigate({ name: 'models', tab: 'downloaded' });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally { setBusy(false); }
          }}>Download</Button>
        </>
      }>
      <div className="stack">
        <h3 style={{ margin: 0 }}>{request.name}</h3>
        {request.description && <p className="muted small" style={{ margin: '0 0 4px' }}>{request.description}</p>}
        <span className="faint mono">{request.repo}</span>

        <List>
          <Row title="Download size" subtitle={formatBytes(requestBytes(request)) + (request.mmproj ? ' (includes vision projector)' : '')} />
          <Row title="Memory" trailing={<VerdictBadge verdict={estimate.verdict} />} subtitle={estimate.explanation} />
          <Row title="Storage available" subtitle={`Keeps ${formatBytes(DISK_RESERVE)} free`}
            trailing={dl.freeBytes === null ? 'Unknown' : formatBytes(dl.freeBytes)} />
          <Row title="License" subtitle={request.licenseName ?? 'Unknown'}
            trailing={request.licenseURL ? <a href={request.licenseURL} target="_blank" rel="noopener noreferrer" className="small">Read license</a> : undefined} />
        </List>

        {request.gated && (
          <Banner kind="warn">Gated model: you must accept its terms on huggingface.co and add your Hugging Face token in Settings, or the download will fail.</Banner>
        )}
        {request.requiresAgreement && (
          <label className="row" style={{ alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1, accentColor: 'var(--accent)' }} />
            <span>I have read and agree to the model license{request.licenseName ? ` (${request.licenseName})` : ''}.</span>
          </label>
        )}
        {estimate.verdict === 'wontFit' && (
          <Banner kind="danger">This model is too large for this device’s memory.</Banner>
        )}
        <p className="faint small">Models are third-party software and can produce inaccurate or offensive output. The file is checked with SHA-256 after download.</p>
        {error && <Banner kind="danger">{error}</Banner>}
        {blocker !== null && blocker !== 'Agree to the license to continue.' && (
          <span className="faint small">{blocker}</span>
        )}
      </div>
    </Sheet>
  );
}
