// Downloaded on-device models: list, load/unload into the engine, import, settings, delete, auto-unload.

import { Observable, newId } from './observable';
import { T } from './records';
import type { EncryptedStore } from '../core/db';
import type { LocalEngine, LoadedModelInfo } from '../core/local/engine';
import { DEFAULT_MODEL_SETTINGS, sanitizeSettings, totalModelBytes, type LocalModelRecord, type LocalModelSettings } from '../core/models/localModel';
import { deleteModelFile, getModelFile, openModelWriter } from '../core/models/opfs';
import { estimateMemory, type MemoryEstimate } from '../core/models/memoryFit';
import { readGGUF } from '../core/models/gguf';
import { LLMError } from '../core/types';

export interface LibraryState {
  models: LocalModelRecord[];
  loadedId: string | null;
  loadingId: string | null;
  loadedInfo: LoadedModelInfo | null;
  /** 0…1 while importing a file. */
  importProgress: number | null;
  /** One-line notice, e.g. "Model unloaded to free memory." */
  banner: string | null;
}

export class LocalLibrary extends Observable<LibraryState> {
  private unloadTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeEngine: () => void;
  /** Called when the set of ready models changes (registry refresh). */
  onChange: () => void = () => {};

  constructor(
    private store: EncryptedStore,
    private engine: LocalEngine,
    private memoryGB: () => number,
    private autoUnloadMinutes: () => number,
  ) {
    super({ models: [], loadedId: null, loadingId: null, loadedInfo: null, importProgress: null, banner: null });
    this.unsubscribeEngine = engine.subscribe(() => this.syncEngine());
    this.syncEngine();
  }

  private syncEngine() {
    const e = this.engine.getState();
    this.set({ loadedId: e.loaded?.id ?? null, loadingId: e.loadingId, loadedInfo: e.loaded });
  }

  dispose() {
    this.unsubscribeEngine();
    if (this.unloadTimer) clearTimeout(this.unloadTimer);
  }

  async reload(): Promise<void> {
    const models = (await this.store.list<LocalModelRecord>(T.localModel)).sort((a, b) => b.addedAt - a.addedAt);
    this.set({ models });
  }

  ready(): LocalModelRecord[] {
    return this.state.models.filter((m) => m.status === 'ready');
  }

  find(id: string): LocalModelRecord | undefined {
    return this.state.models.find((m) => m.id === id);
  }

  async save(record: LocalModelRecord): Promise<void> {
    await this.store.put(T.localModel, record, { sort: record.addedAt });
    await this.reload();
  }

  estimate(record: LocalModelRecord, contextLength = record.settings.contextLength): MemoryEstimate {
    return estimateMemory(record.model.sizeBytes, record.mmproj?.sizeBytes ?? 0, contextLength, this.memoryGB());
  }

  storageBytes(): number {
    return this.state.models.reduce((sum, m) => sum + totalModelBytes(m), 0);
  }

  dismissBanner() { this.set({ banner: null }); }

  // ---- load / unload ----

  async load(id: string): Promise<LoadedModelInfo> {
    const record = this.find(id);
    if (!record || record.status !== 'ready') throw new LLMError('modelNotFound', 'This model isn’t downloaded.');
    if (this.estimate(record).verdict === 'wontFit') {
      throw new LLMError('modelLoadFailed', 'This model is too large for this device’s memory. If your device has more memory than shown, set it in Settings → Device memory.');
    }
    const model = await getModelFile(record.model.fileName);
    const mmproj = record.mmproj ? await getModelFile(record.mmproj.fileName) : undefined;
    if (!model || model.size !== record.model.sizeBytes || (record.mmproj && !mmproj)) {
      throw new LLMError('modelNotFound', 'The model file is missing or incomplete. The browser may have cleared its storage; delete the model and download it again.');
    }
    this.set({ banner: null });
    const info = await this.engine.load({ id, name: record.name, model, mmproj: mmproj ?? undefined, settings: record.settings });
    this.touch();
    return info;
  }

  /** Loads the model unless it is already loaded. */
  async ensureLoaded(id: string): Promise<LoadedModelInfo> {
    const loaded = this.engine.loaded;
    if (loaded?.id === id) { this.touch(); return loaded; }
    return this.load(id);
  }

  async unload(reason: string | null = null): Promise<void> {
    if (this.unloadTimer) clearTimeout(this.unloadTimer);
    if (!this.engine.loaded) return;
    await this.engine.unload();
    this.set({ banner: reason });
  }

  /** Restarts the inactivity timer (call after every use). */
  touch(): void {
    if (this.unloadTimer) clearTimeout(this.unloadTimer);
    const minutes = this.autoUnloadMinutes();
    if (minutes <= 0) return;
    this.unloadTimer = setTimeout(() => {
      if (this.engine.getState().generating) { this.touch(); return; }
      void this.unload('The model was unloaded after inactivity to free memory. It reloads on your next message.');
    }, minutes * 60_000);
  }

  // ---- settings ----

  async saveSettings(id: string, settings: LocalModelSettings): Promise<void> {
    const record = this.find(id);
    if (!record) return;
    const clean = sanitizeSettings(settings, record.trainedContext);
    await this.save({ ...record, settings: clean });
    if (this.engine.loaded?.id === id) await this.unload('Settings saved. The model reloads on your next message.');
  }

  // ---- delete ----

  async delete(id: string): Promise<void> {
    const record = this.find(id);
    if (!record) return;
    if (this.engine.loaded?.id === id) await this.unload();
    await deleteModelFile(record.model.fileName);
    if (record.mmproj) await deleteModelFile(record.mmproj.fileName);
    await this.store.delete([id]);
    await this.reload();
    this.onChange();
  }

  // ---- import from disk ----

  private async copyIn(file: File, fileName: string): Promise<void> {
    const writer = await openModelWriter(fileName, true);
    const reader = file.stream().getReader();
    let done = 0;
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        await writer.write(r.value);
        done += r.value.byteLength;
        this.set({ importProgress: file.size ? done / file.size : null });
      }
      await writer.close();
    } catch (e) {
      await writer.abort();
      await deleteModelFile(fileName);
      throw e;
    }
  }

  /** Imports a .gguf model chosen by the user. */
  async importModel(file: File): Promise<LocalModelRecord> {
    if (!file.name.toLowerCase().endsWith('.gguf')) throw new Error('Choose a .gguf model file.');
    const meta = await readGGUF(file).catch(() => { throw new Error('This file isn’t a valid GGUF model.'); });
    if (meta.isProjector) throw new Error('This is a vision projector (mmproj). Import the model first, then add the projector from the model’s menu.');
    const id = newId();
    const fileName = `${id}-model.gguf`;
    this.set({ importProgress: 0 });
    try {
      await this.copyIn(file, fileName);
    } finally {
      this.set({ importProgress: null });
    }
    const now = Date.now();
    const record: LocalModelRecord = {
      id,
      name: meta.name || file.name.replace(/\.gguf$/i, ''),
      source: 'import',
      quantization: meta.quantization,
      trainedContext: meta.contextLength,
      architecture: meta.architecture,
      model: { url: '', fileName, sourcePath: file.name, sizeBytes: file.size },
      status: 'ready',
      settings: { ...DEFAULT_MODEL_SETTINGS, contextLength: Math.min(meta.contextLength ?? 4096, DEFAULT_MODEL_SETTINGS.contextLength) },
      addedAt: now,
    };
    await this.save(record);
    this.onChange();
    return record;
  }

  /** Adds a vision projector (mmproj .gguf) to an imported or downloaded model. */
  async attachProjector(id: string, file: File): Promise<void> {
    const record = this.find(id);
    if (!record) return;
    const meta = await readGGUF(file).catch(() => { throw new Error('This file isn’t a valid GGUF file.'); });
    if (!meta.isProjector) throw new Error('This file isn’t a vision projector (mmproj).');
    const fileName = `${id}-mmproj.gguf`;
    if (this.engine.loaded?.id === id) await this.unload();
    this.set({ importProgress: 0 });
    try {
      await this.copyIn(file, fileName);
    } finally {
      this.set({ importProgress: null });
    }
    await this.save({ ...record, mmproj: { url: '', fileName, sourcePath: file.name, sizeBytes: file.size } });
    this.onChange();
  }
}
