/// <reference lib="webworker" />
// Appends to an OPFS model file with a sync access handle. Used only where the main thread lacks createWritable.

interface SyncHandle {
  getSize(): number;
  truncate(size: number): void;
  write(buffer: ArrayBufferView | ArrayBuffer, options?: { at?: number }): number;
  flush(): void;
  close(): void;
}

let handle: SyncHandle | null = null;
let offset = 0;

const post = (msg: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(msg);

self.onmessage = async (e: MessageEvent) => {
  const { id, op } = e.data as { id: number; op: string };
  try {
    if (op === 'open') {
      const { name, truncate } = e.data as { name: string; truncate: boolean };
      if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,127}$/.test(name) || name.includes('..')) throw new Error('Invalid file name');
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('models', { create: true });
      const file = await dir.getFileHandle(name, { create: true });
      const create = (file as unknown as { createSyncAccessHandle?: () => Promise<SyncHandle> }).createSyncAccessHandle;
      if (!create) throw new Error('NotSupported');
      handle = await create.call(file);
      if (truncate) handle.truncate(0);
      offset = handle.getSize();
      post({ id, ok: true, size: offset });
    } else if (op === 'write') {
      if (!handle) throw new Error('File not open');
      const data = new Uint8Array((e.data as { data: ArrayBuffer }).data);
      let written = 0;
      while (written < data.byteLength) {
        written += handle.write(data.subarray(written), { at: offset + written });
      }
      offset += written;
      post({ id, ok: true });
    } else if (op === 'close') {
      handle?.flush();
      handle?.close();
      handle = null;
      post({ id, ok: true });
    }
  } catch (err) {
    post({ id, ok: false, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
};
