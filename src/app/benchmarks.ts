// On-device benchmark: prompt processing (pp) and text generation (tg) speed, averaged over runs.

import { Observable, newId } from './observable';
import { T, type BenchmarkResult } from './records';
import type { EncryptedStore } from '../core/db';
import type { LocalLibrary } from './library';
import type { LocalEngine } from '../core/local/engine';
import { deviceLabel, type DeviceInfo } from '../core/models/device';

export interface BenchmarkConfig {
  ppTokens: number;
  tgTokens: number;
  repetitions: number;
}

export const BENCHMARK_PRESETS: { label: string; config: BenchmarkConfig }[] = [
  { label: 'Quick', config: { ppTokens: 128, tgTokens: 32, repetitions: 1 } },
  { label: 'Standard', config: { ppTokens: 512, tgTokens: 128, repetitions: 3 } },
];

export interface BenchmarkState {
  results: BenchmarkResult[];
  runningModelId: string | null;
  /** "Loading model…", "Run 2 of 3…" */
  status: string | null;
  error: string | null;
}

async function measureMemory(): Promise<number | null> {
  try {
    const p = performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>; memory?: { usedJSHeapSize: number } };
    if (globalThis.crossOriginIsolated && p.measureUserAgentSpecificMemory) return (await p.measureUserAgentSpecificMemory()).bytes;
    return p.memory?.usedJSHeapSize ?? null;
  } catch {
    return null;
  }
}

export class BenchmarkStore extends Observable<BenchmarkState> {
  private abort: AbortController | null = null;

  constructor(private store: EncryptedStore, private library: LocalLibrary, private engine: LocalEngine, private device: () => DeviceInfo) {
    super({ results: [], runningModelId: null, status: null, error: null });
  }

  async reload(): Promise<void> {
    const results = (await this.store.list<BenchmarkResult>(T.benchmark)).sort((a, b) => b.date - a.date);
    this.set({ results });
  }

  async run(modelId: string, config: BenchmarkConfig): Promise<BenchmarkResult | null> {
    if (this.state.runningModelId) return null;
    const record = this.library.find(modelId);
    if (!record) return null;
    this.abort = new AbortController();
    this.set({ runningModelId: modelId, status: 'Loading model…', error: null });
    try {
      const info = await this.library.ensureLoaded(modelId);
      let pp = 0, tg = 0, ppN = 0, tgN = 0;
      let peak = await measureMemory();
      for (let i = 0; i < config.repetitions; i++) {
        this.set({ status: config.repetitions > 1 ? `Run ${i + 1} of ${config.repetitions}…` : 'Running…' });
        const r = await this.engine.benchmark(config.ppTokens, config.tgTokens, this.abort.signal);
        pp += r.ppTokensPerSecond; tg += r.tgTokensPerSecond; ppN = r.ppTokens; tgN = r.tgTokens;
        const mem = await measureMemory();
        if (mem !== null) peak = Math.max(peak ?? 0, mem);
      }
      const result: BenchmarkResult = {
        id: newId(),
        date: Date.now(),
        modelName: record.name,
        quantization: record.quantization ?? null,
        sizeBytes: record.model.sizeBytes,
        contextLength: info.contextLength,
        threads: info.threads,
        usesGPU: info.usesGPU,
        loadMs: info.loadMs,
        device: deviceLabel(this.device()),
        peakMemoryBytes: peak,
        ppTokensPerSecond: pp / config.repetitions,
        tgTokensPerSecond: tg / config.repetitions,
        ppTokens: ppN,
        tgTokens: tgN,
      };
      await this.store.put(T.benchmark, result, { sort: result.date });
      await this.reload();
      return result;
    } catch (e) {
      if (!this.abort?.signal.aborted) this.set({ error: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      this.abort = null;
      this.library.touch();
      this.set({ runningModelId: null, status: null });
    }
  }

  dismissError(): void {
    this.set({ error: null });
  }

  cancel(): void {
    this.abort?.abort();
  }

  async delete(id: string): Promise<void> {
    await this.store.delete([id]);
    await this.reload();
  }

  async deleteAll(): Promise<void> {
    await this.store.delete(this.state.results.map((r) => r.id));
    await this.reload();
  }
}
