// Model files live in the Origin Private File System, directory "models".
// File names are opaque ids (no repo or model names on disk). Writes go through `createWritable` when the
// browser has it on the main thread, otherwise through a worker with a sync access handle (older Safari).

const DIR = 'models';

export class StorageUnsupportedError extends Error {
  constructor() {
    super('This browser can’t store model files (the Origin Private File System is unavailable). Use a current version of Chrome, Edge, Safari or Firefox, and don’t use a private window.');
    this.name = 'StorageUnsupportedError';
  }
}

export function opfsSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.storage && typeof navigator.storage.getDirectory === 'function';
}

async function modelsDir(): Promise<FileSystemDirectoryHandle> {
  if (!opfsSupported()) throw new StorageUnsupportedError();
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(DIR, { create: true });
  } catch {
    throw new StorageUnsupportedError();
  }
}

/** Only ids we generated: letters, digits, dash, dot. Never a path. */
export function isSafeFileName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9.-]{0,127}$/.test(name) && !name.includes('..');
}

function check(name: string) {
  if (!isSafeFileName(name)) throw new Error(`Invalid model file name: ${name}`);
}

export async function getModelFile(name: string): Promise<File | null> {
  check(name);
  try {
    const handle = await (await modelsDir()).getFileHandle(name);
    return await handle.getFile();
  } catch (e) {
    if (e instanceof StorageUnsupportedError) throw e;
    return null;
  }
}

export async function modelFileSize(name: string): Promise<number> {
  return (await getModelFile(name))?.size ?? 0;
}

export async function deleteModelFile(name: string): Promise<void> {
  check(name);
  try {
    await (await modelsDir()).removeEntry(name);
  } catch (e) {
    if (e instanceof StorageUnsupportedError) throw e;
    // already gone
  }
}

export async function listModelFiles(): Promise<{ name: string; size: number }[]> {
  const dir = await modelsDir();
  const out: { name: string; size: number }[] = [];
  // `entries()` is in every OPFS implementation but missing from some DOM typings.
  const iterable = (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries();
  for await (const [name, handle] of iterable) {
    if (handle.kind === 'file') out.push({ name, size: (await (handle as FileSystemFileHandle).getFile()).size });
  }
  return out;
}

/** Removes the whole models directory (Reset). */
export async function deleteAllModelFiles(): Promise<void> {
  if (!opfsSupported()) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(DIR, { recursive: true });
  } catch {
    // nothing stored
  }
}

export interface ModelFileWriter {
  /** Bytes already in the file when it was opened (the resume offset). */
  readonly startSize: number;
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  /** Closes without guaranteeing a flush; the partial file stays for a later resume. */
  abort(): Promise<void>;
}

/**
 * Opens a model file for appending. With `truncate` the file starts empty.
 */
export async function openModelWriter(name: string, truncate: boolean): Promise<ModelFileWriter> {
  check(name);
  const dir = await modelsDir();
  const handle = await dir.getFileHandle(name, { create: true });
  if (typeof (handle as { createWritable?: unknown }).createWritable === 'function') {
    const startSize = truncate ? 0 : (await handle.getFile()).size;
    const stream = await handle.createWritable({ keepExistingData: !truncate });
    if (truncate) await stream.truncate(0);
    else await stream.seek(startSize);
    let closed = false;
    return {
      startSize,
      write: async (chunk) => { await stream.write(chunk as Uint8Array<ArrayBuffer>); },
      close: async () => { if (!closed) { closed = true; await stream.close(); } },
      // close() (not abort()) so the bytes written so far are kept for resuming.
      abort: async () => { if (!closed) { closed = true; await stream.close().catch(() => undefined); } },
    };
  }
  return WorkerWriter.open(name, truncate);
}

// ---- Worker fallback (createSyncAccessHandle) ----

type WorkerReply = { id: number; ok: true; size?: number } | { id: number; ok: false; error: string };

class WorkerWriter implements ModelFileWriter {
  private nextId = 1;
  private pending = new Map<number, (r: WorkerReply) => void>();
  private closed = false;
  private size = 0;

  get startSize() { return this.size; }

  private constructor(private worker: Worker) {
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      this.pending.get(e.data.id)?.(e.data);
      this.pending.delete(e.data.id);
    };
  }

  static async open(name: string, truncate: boolean): Promise<WorkerWriter> {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./opfsWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      throw new StorageUnsupportedError();
    }
    const writer = new WorkerWriter(worker);
    const reply = await writer.call({ op: 'open', name, truncate });
    if (!reply.ok) {
      worker.terminate();
      throw reply.error.includes('NotSupported') ? new StorageUnsupportedError() : new Error(reply.error);
    }
    writer.size = reply.size ?? 0;
    return writer;
  }

  private call(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<WorkerReply> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker.postMessage({ ...msg, id }, transfer);
    });
  }

  async write(chunk: Uint8Array): Promise<void> {
    const copy = chunk.slice(); // transfer a private copy
    const reply = await this.call({ op: 'write', data: copy.buffer }, [copy.buffer]);
    if (!reply.ok) throw new Error(reply.error);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const reply = await this.call({ op: 'close' });
    this.worker.terminate();
    if (!reply.ok) throw new Error(reply.error);
  }

  async abort(): Promise<void> {
    await this.close().catch(() => undefined);
  }
}
