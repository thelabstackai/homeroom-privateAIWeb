import { useState } from 'react';
import { PageHeader, Section, List, Row, Button, IconButton, EmptyState, Banner, Segmented, Spinner, formatDate } from '../kit';
import { useSession, useObservable } from '../hooks';
import { BENCHMARK_PRESETS } from '../../app/benchmarks';
import { formatBytes } from '../../core/models/memoryFit';
import { deviceLabel } from '../../core/models/device';
import { href } from '../router';
import { useFeedback } from '../kit';

export function BenchmarkScreen() {
  const session = useSession();
  const bench = useObservable(session.benchmarks);
  const lib = useObservable(session.library);
  const { confirm, alert } = useFeedback();

  const ready = lib.models.filter(m => m.status === 'ready');

  const [chosenId, setModelId] = useState<string | null>(null);
  const modelId = chosenId && ready.some((m) => m.id === chosenId) ? chosenId : ready[0]?.id ?? null;
  const [presetIndex, setPresetIndex] = useState(0);
  const preset = BENCHMARK_PRESETS[presetIndex] ?? BENCHMARK_PRESETS[0]!;

  return (
    <>
      <PageHeader title="Benchmark" back={() => history.back()} />
      <div className="page">
        <div className="page-narrow stack">
          <p className="muted">Measures how fast on-device models run in this browser: prompt processing and text generation, in tokens per second.</p>

          <Section title="Device">
            <div className="card card-pad stack" style={{ gap: 4 }}>
              <h3>{deviceLabel(session.device)}</h3>
              <div className="muted small">{session.device.cores} CPU threads</div>
              <div className="muted small">WebGPU {session.device.webGPU ? 'yes' : 'no'}{session.device.gpuName ? ` (${session.device.gpuName})` : ''}</div>
              <div className="muted small">{globalThis.crossOriginIsolated ? 'Multi-threading on' : 'Multi-threading off (the site isn\'t cross-origin isolated)'}</div>
            </div>
          </Section>

          {ready.length === 0
            ? <EmptyState icon="gauge" title="No downloaded models">
                <a href={href({ name: 'models', tab: 'recommended' })}>Browse models</a>
              </EmptyState>
            : <>
                <div className="stack">
                  <label className="muted small">Model</label>
                  <select className="select" aria-label="Model" value={modelId ?? ''} onChange={(e) => setModelId(e.target.value || null)}>
                    {ready.map(m => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>

                  <label className="muted small">Preset</label>
                  <Segmented
                    value={preset.label}
                    options={BENCHMARK_PRESETS.map(p => ({ value: p.label, label: p.label }))}
                    onChange={(label) => {
                      const idx = BENCHMARK_PRESETS.findIndex(p => p.label === label);
                      if (idx >= 0) setPresetIndex(idx);
                    }}
                    label="Benchmark preset"
                  />

                  <Button
                    variant="primary"
                    disabled={!modelId || !!bench.runningModelId}
                    onClick={async () => {
                      if (!modelId || bench.runningModelId) return;
                      await session.benchmarks.run(modelId, preset.config); // failures land in bench.error
                    }}>
                    Run benchmark
                  </Button>

                  {bench.runningModelId && (
                    <div className="stack">
                      <Spinner label={bench.status ?? 'Running…'} />
                      <div className="muted small">{bench.status}</div>
                      <Button variant="danger" onClick={() => session.benchmarks.cancel()}>Cancel</Button>
                    </div>
                  )}

                  {bench.error && (
                    <Banner kind="danger" onDismiss={() => session.benchmarks.dismissError()}>
                      {bench.error}
                    </Banner>
                  )}
                </div>

                {bench.results.length > 0 && (
                  <Section title="Results" footer={
                    <Button variant="danger" small onClick={async () => {
                      if (!(await confirm({ title: 'Clear all results?', confirmLabel: 'Clear', destructive: true }))) return;
                      try { await session.benchmarks.deleteAll(); } catch (e) { void alert('Something went wrong', e instanceof Error ? e.message : String(e)); }
                    }}>Clear all</Button>
                  }>
                    <List>
                      {bench.results.map(r => (
                        <Row
                          key={r.id}
                          title={`${r.modelName}${r.quantization ? ' · ' + r.quantization : ''}`}
                          subtitle={
                            <>
                              <span>{r.ppTokensPerSecond.toFixed(1)} t/s prompt · {r.tgTokensPerSecond.toFixed(1)} t/s generation</span>
                              <br />
                              <span>{r.usesGPU ? 'WebGPU' : 'CPU'} · {r.threads} threads · load {(r.loadMs / 1000).toFixed(1)} s</span>
                              {r.peakMemoryBytes ? ` · ${formatBytes(r.peakMemoryBytes)} memory` : ''}
                              <br />
                              <span className="faint">{formatDate(r.date)} · {r.device}</span>
                            </>
                          }
                          trailing={
                            <IconButton icon="trash" label="Delete result" size={16} onClick={() => void session.benchmarks.delete(r.id)} />
                          }
                        />
                      ))}
                    </List>
                  </Section>
                )}
              </>
          }
        </div>
      </div>
    </>
  );
}
