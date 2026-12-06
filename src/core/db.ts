// Storage: a plaintext `meta` area (vault parameters, lockout counters) and an encrypted record store.
// Record payloads are AES-GCM sealed with the data key; only id/type/parent/sort stay in the clear for indexing.

import { openBytes, openJSON, sealBytes, sealJSON } from './crypto';

export interface RecordRow {
  id: string;
  type: string;
  parent: string | null;
  sort: number;
  iv: Uint8Array<ArrayBuffer>;
  ct: Uint8Array<ArrayBuffer>;
}

export interface Backend {
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  getRow(id: string): Promise<RecordRow | undefined>;
  putRow(row: RecordRow): Promise<void>;
  deleteRows(ids: string[]): Promise<void>;
  rowsByType(type: string): Promise<RecordRow[]>;
  rowsByParent(parent: string): Promise<RecordRow[]>;
  /** Deletes the whole database (Reset). */
  destroy(): Promise<void>;
}

export class MemoryBackend implements Backend {
  private meta = new Map<string, unknown>();
  private rows = new Map<string, RecordRow>();
  async getMeta<T>(key: string) { return structuredClone(this.meta.get(key)) as T | undefined; }
  async setMeta(key: string, value: unknown) { this.meta.set(key, structuredClone(value)); }
  async getRow(id: string) { return this.rows.get(id); }
  async putRow(row: RecordRow) { this.rows.set(row.id, row); }
  async deleteRows(ids: string[]) { ids.forEach((id) => this.rows.delete(id)); }
  async rowsByType(type: string) { return [...this.rows.values()].filter((r) => r.type === type); }
  async rowsByParent(parent: string) { return [...this.rows.values()].filter((r) => r.parent === parent); }
  async destroy() { this.meta.clear(); this.rows.clear(); }
}

const DB_NAME = 'homeroom';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IDBBackend implements Backend {
  private constructor(private db: IDBDatabase) {}

  static async open(): Promise<IDBBackend> {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('meta');
      const records = db.createObjectStore('records', { keyPath: 'id' });
      records.createIndex('type', 'type');
      records.createIndex('parent', 'parent');
    };
    const db = await req(open);
    db.onversionchange = () => db.close(); // another tab is resetting
    return new IDBBackend(db);
  }

  private store(name: 'meta' | 'records', mode: IDBTransactionMode) {
    return this.db.transaction(name, mode).objectStore(name);
  }

  async getMeta<T>(key: string) { return (await req(this.store('meta', 'readonly').get(key))) as T | undefined; }
  async setMeta(key: string, value: unknown) { await req(this.store('meta', 'readwrite').put(value, key)); }
  async getRow(id: string) { return (await req(this.store('records', 'readonly').get(id))) as RecordRow | undefined; }
  async putRow(row: RecordRow) { await req(this.store('records', 'readwrite').put(row)); }

  async deleteRows(ids: string[]) {
    if (ids.length === 0) return;
    const tx = this.db.transaction('records', 'readwrite');
    const s = tx.objectStore('records');
    ids.forEach((id) => s.delete(id));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async rowsByType(type: string) {
    return (await req(this.store('records', 'readonly').index('type').getAll(type))) as RecordRow[];
  }

  async rowsByParent(parent: string) {
    return (await req(this.store('records', 'readonly').index('parent').getAll(parent))) as RecordRow[];
  }

  async destroy() {
    this.db.close();
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.deleteDatabase(DB_NAME);
      r.onsuccess = () => resolve();
      r.onerror = () => reject(r.error);
      r.onblocked = () => resolve(); // other tabs close on versionchange; deletion completes after
    });
  }
}

/** Encrypted typed records. Exists only while the app is unlocked (holds the data key). */
export class EncryptedStore {
  constructor(private backend: Backend, private dek: CryptoKey) {}

  async put<T extends { id: string }>(type: string, value: T, opts: { parent?: string | null; sort?: number } = {}): Promise<void> {
    const sealed = await sealJSON(this.dek, value, `${type}:${value.id}`);
    await this.backend.putRow({ id: value.id, type, parent: opts.parent ?? null, sort: opts.sort ?? 0, iv: sealed.iv, ct: sealed.ct });
  }

  async get<T>(type: string, id: string): Promise<T | undefined> {
    const row = await this.backend.getRow(id);
    if (!row || row.type !== type) return undefined;
    return openJSON<T>(this.dek, row, `${type}:${id}`);
  }

  /** All records of a type, sorted by their sort key (ascending). */
  async list<T>(type: string): Promise<T[]> {
    return this.openAll<T>(await this.backend.rowsByType(type));
  }

  async children<T>(type: string, parent: string): Promise<T[]> {
    return this.openAll<T>((await this.backend.rowsByParent(parent)).filter((r) => r.type === type));
  }

  async delete(ids: string[]): Promise<void> {
    await this.backend.deleteRows(ids);
  }

  /** Deletes a record and every record whose parent is it (one level). */
  async deleteWithChildren(id: string): Promise<string[]> {
    const kids = await this.backend.rowsByParent(id);
    await this.backend.deleteRows([id, ...kids.map((k) => k.id)]);
    return kids.map((k) => k.id);
  }

  async putBytes(id: string, data: Uint8Array<ArrayBuffer>, parent: string | null = null): Promise<void> {
    const sealed = await sealBytes(this.dek, data, `bytes:${id}`);
    await this.backend.putRow({ id, type: 'bytes', parent, sort: 0, iv: sealed.iv, ct: sealed.ct });
  }

  async getBytes(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const row = await this.backend.getRow(id);
    if (!row || row.type !== 'bytes') return undefined;
    return openBytes(this.dek, row, `bytes:${id}`);
  }

  private async openAll<T>(rows: RecordRow[]): Promise<T[]> {
    rows.sort((a, b) => a.sort - b.sort);
    return Promise.all(rows.map((r) => openJSON<T>(this.dek, r, `${r.type}:${r.id}`)));
  }
}
