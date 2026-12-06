// Model downloads: one file at a time, resumable (HTTP Range), SHA-256 verified, into OPFS.
// Downloads pause when the app locks (the record store needs the data key) and resume after unlock.
// The Hugging Face token is attached only to huggingface.co URLs; browsers drop it on the cross-origin
// redirect to the CDN.

import { Observable, newId } from './observable';
import type { LocalLibrary } from './library';
import type { HuggingFaceClient } from '../core/models/hf';
import { recordForRequest, requestBytes, plannedContext, type DownloadRequest, type LocalModelRecord, type ModelPart } from '../core/models/localModel';
import { deleteModelFile, getModelFile, listModelFiles, openModelWriter } from '../core/models/opfs';
import { runTransfer, TransferError } from '../core/models/transfer';
import { estimateMemory } from '../core/models/memoryFit';
import { freeStorageBytes, requestPersistentStorage } from '../core/models/device';
import { readGGUF } from '../core/models/gguf';

/** Keep this much browser storage free after a download. */
export const DISK_RESERVE = 500 * 1024 * 1024;

export type JobState = 'queued' | 'downloading' | 'paused' | 'failed' | 'done';

export interface DownloadJob {
  key: string;
  recordId: string;
  part: 'model' | 'mmproj';
  name: string;
  received: number;
  total: number;
  state: JobState;
  error: string | null;
  /** Bytes per second (smoothed) while downloading. */
  speed: number;
}

export interface DownloadState {
  jobs: DownloadJob[];
  freeBytes: number | null;
}

export class DownloadCoordinator extends Observable<DownloadState> {
  private controllers = new Map<string, AbortController>();
  private active = new Map<string, Promise<void>>();
  private running = false;
  private disposed = false;

  constructor(private library: LocalLibrary, private hf: HuggingFaceClient, private memoryGB: () => number) {
    super({ jobs: [], freeBytes: null });
  }

  async refreshFreeSpace(): Promise<void> {
    this.set({ freeBytes: await freeStorageBytes() });
  }

  jobsFor(recordId: string): DownloadJob[] {
    return this.state.jobs.filter((j) => j.recordId === recordId);
  }

  /** Overall 0…1 progress for a model that is downloading. */
  progress(recordId: string): number | null {
    const jobs = this.jobsFor(recordId);
    if (!jobs.length) return null;
    const total = jobs.reduce((s, j) => s + j.total, 0);
    return total ? jobs.reduce((s, j) => s + j.received, 0) / total : 0;
  }

  isDuplicate(r: DownloadRequest): boolean {
    return this.library.getState().models.some((m) =>
      (r.catalogId && m.catalogId === r.catalogId) || (m.repo === r.repo && m.model.sourcePath === r.file.path));
  }

  /** Why the download can't start, or null if it can. */
  blocker(r: DownloadRequest, agreed: boolean): string | null {
    if (r.requiresAgreement && !agreed) return 'Agree to the license to continue.';
    if (this.isDuplicate(r)) return 'This model is already downloaded or downloading.';
    if (estimateMemory(r.file.sizeBytes, r.mmproj?.sizeBytes ?? 0, plannedContext(r), this.memoryGB()).verdict === 'wontFit') {
      return 'This model is too large for this device’s memory.';
    }
    const free = this.state.freeBytes;
    if (free !== null && free < requestBytes(r) + DISK_RESERVE) return 'Not enough browser storage for this model.';
    return null;
  }

  async start(r: DownloadRequest, agreed: boolean): Promise<LocalModelRecord> {
    await this.refreshFreeSpace();
    const blocked = this.blocker(r, agreed);
    if (blocked) throw new Error(blocked);
    await requestPersistentStorage();
    const record = recordForRequest(r, newId(), Date.now());
    await this.library.save(record);
    this.enqueue(record);
    return record;
  }

  private enqueue(record: LocalModelRecord, state: JobState = 'queued', error: string | null = null) {
    const parts: Array<['model' | 'mmproj', ModelPart]> = [['model', record.model]];
    if (record.mmproj) parts.push(['mmproj', record.mmproj]);
    const existing = new Set(this.state.jobs.map((j) => j.key));
    const added: DownloadJob[] = parts
      .filter(([part]) => !existing.has(`${record.id}:${part}`))
      .map(([part, p]) => ({ key: `${record.id}:${part}`, recordId: record.id, part, name: record.name, received: 0, total: p.sizeBytes, state, error, speed: 0 }));
    this.set({ jobs: [...this.state.jobs, ...added] });
    void this.pump();
  }

  /** After unlock: delete orphaned files, resume unfinished downloads, show failed ones. */
  async restore(): Promise<void> {
    try {
      const known = new Set(this.library.getState().models.flatMap((m) => [m.model.fileName, m.mmproj?.fileName]));
      for (const f of await listModelFiles()) if (!known.has(f.name)) await deleteModelFile(f.name);
    } catch {
      // Storage unavailable: downloads will report it.
    }
    for (const m of this.library.getState().models) {
      if (m.status === 'downloading') this.enqueue(m);
      else if (m.status === 'failed') this.enqueue(m, 'failed', m.error ?? 'Download failed.');
    }
    // Show real progress for partial files.
    for (const j of this.state.jobs) {
      const rec = this.library.find(j.recordId);
      const part = j.part === 'model' ? rec?.model : rec?.mmproj;
      const size = part ? (await getModelFile(part.fileName))?.size ?? 0 : 0;
      this.patch(j.key, { received: Math.min(size, j.total) });
    }
    await this.refreshFreeSpace();
  }

  private patch(key: string, p: Partial<DownloadJob>) {
    this.set({ jobs: this.state.jobs.map((j) => (j.key === key ? { ...j, ...p } : j)) });
  }

  private async pump(): Promise<void> {
    if (this.running || this.disposed) return;
    const job = this.state.jobs.find((j) => j.state === 'queued');
    if (!job) return;
    this.running = true;
    const run = this.run(job);
    this.active.set(job.key, run);
    try {
      await run;
    } finally {
      this.active.delete(job.key);
      this.running = false;
    }
    void this.pump();
  }

  private async run(job: DownloadJob): Promise<void> {
    const record = this.library.find(job.recordId);
    const part = job.part === 'model' ? record?.model : record?.mmproj;
    if (!record || !part) {
      this.set({ jobs: this.state.jobs.filter((j) => j.key !== job.key) });
      return;
    }
    const controller = new AbortController();
    this.controllers.set(job.key, controller);
    this.patch(job.key, { state: 'downloading', error: null, speed: 0 });
    let lastBytes = -1;
    let lastTime = performance.now();
    let speed = 0;
    try {
      await runTransfer(
        { url: part.url, headers: this.hf.headersFor(part.url), expectedSize: part.sizeBytes, sha256: part.sha256 },
        {
          fetch: (input, init) => fetch(input, init),
          openWriter: (truncate) => openModelWriter(part.fileName, truncate),
          readExisting: () => getModelFile(part.fileName),
          deleteFile: () => deleteModelFile(part.fileName),
        },
        controller.signal,
        ({ received }) => {
          const now = performance.now();
          if (lastBytes >= 0 && now > lastTime) {
            const inst = ((received - lastBytes) * 1000) / (now - lastTime);
            speed = speed ? speed * 0.8 + inst * 0.2 : inst;
          }
          lastBytes = received;
          lastTime = now;
          this.patch(job.key, { received, speed });
        },
      );
      this.patch(job.key, { state: 'done', received: part.sizeBytes, speed: 0 });
      await this.finishIfComplete(record.id);
    } catch (e) {
      if (e instanceof TransferError && e.code === 'paused') {
        this.patch(job.key, { state: 'paused', speed: 0 });
      } else if (e instanceof TransferError && e.code === 'cancelled') {
        // cancel() removes the job and files.
      } else {
        const message = e instanceof Error ? e.message : String(e);
        this.patch(job.key, { state: 'failed', error: message, speed: 0 });
        const current = this.library.find(record.id);
        if (current && !this.disposed) await this.library.save({ ...current, status: 'failed', error: message });
      }
    } finally {
      this.controllers.delete(job.key);
      void this.refreshFreeSpace();
    }
  }

  private async finishIfComplete(recordId: string) {
    const jobs = this.jobsFor(recordId);
    if (!jobs.every((j) => j.state === 'done')) return;
    const record = this.library.find(recordId);
    if (!record) return;
    let extra: Partial<LocalModelRecord> = {};
    const file = await getModelFile(record.model.fileName);
    if (file) {
      try {
        const meta = await readGGUF(file);
        extra = { architecture: meta.architecture, trainedContext: record.trainedContext ?? meta.contextLength, quantization: record.quantization ?? meta.quantization };
      } catch {
        // Metadata is optional.
      }
    }
    await this.library.save({ ...record, ...extra, status: 'ready', error: undefined });
    this.set({ jobs: this.state.jobs.filter((j) => j.recordId !== recordId) });
    this.library.onChange();
  }

  pause(key: string): void {
    const job = this.state.jobs.find((j) => j.key === key);
    if (!job) return;
    if (job.state === 'downloading') this.controllers.get(key)?.abort('pause');
    else if (job.state === 'queued') this.patch(key, { state: 'paused' });
  }

  resume(key: string): void {
    const job = this.state.jobs.find((j) => j.key === key);
    if (job && (job.state === 'paused' || job.state === 'failed')) {
      this.patch(key, { state: 'queued', error: null });
      const rec = this.library.find(job.recordId);
      if (rec && rec.status === 'failed') void this.library.save({ ...rec, status: 'downloading', error: undefined });
      void this.pump();
    }
  }

  retry(key: string): void {
    this.resume(key);
  }

  /** Stops and removes a download and its partial files. */
  async cancel(recordId: string): Promise<void> {
    const jobs = this.jobsFor(recordId);
    for (const j of jobs) this.controllers.get(j.key)?.abort('cancel');
    // Wait until the transfer has closed its file, so the delete below isn't blocked by an open writer.
    await Promise.all(jobs.map((j) => this.active.get(j.key)?.catch(() => undefined)));
    this.set({ jobs: this.state.jobs.filter((j) => j.recordId !== recordId) });
    await this.library.delete(recordId);
  }

  /** On lock: pause everything (partial files stay for resuming). */
  dispose(): void {
    this.disposed = true;
    this.controllers.forEach((c) => c.abort('pause'));
  }
}
