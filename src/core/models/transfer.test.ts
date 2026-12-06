import { describe, expect, it } from 'vitest';
import { runTransfer, TransferError, type TransferIO } from './transfer';
import type { ModelFileWriter } from './opfs';
import { SHA256 } from '../sha256';
import { recordForRequest, requestFromCatalog, requestFromHF, sanitizeSettings, DEFAULT_MODEL_SETTINGS, isOpenLicense } from './localModel';
import { catalog } from './catalog';

const payload = new Uint8Array(10_000).map((_, i) => (i * 31 + 7) & 0xff);
const sha = new SHA256().update(payload).digestHex();

/** In-memory "OPFS file" plus a fake server that honours (or ignores) Range. */
function harness(opts: { existing?: Uint8Array; honourRange?: boolean; chunk?: number; body?: Uint8Array; failAfter?: number } = {}) {
  let file = opts.existing ? opts.existing.slice() : new Uint8Array(0);
  const requests: Record<string, string>[] = [];
  let deleted = false;
  const body = opts.body ?? payload;
  const io: TransferIO = {
    fetch: (async (_url: string, init: RequestInit) => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      requests.push(headers);
      const range = headers.Range ? Number(/bytes=(\d+)-/.exec(headers.Range)?.[1]) : 0;
      const honour = opts.honourRange ?? true;
      const start = honour ? range : 0;
      const slice = body.slice(start);
      const chunk = opts.chunk ?? 1000;
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(c) {
          if (init.signal?.aborted) { c.error(new DOMException('aborted', 'AbortError')); return; }
          if (opts.failAfter !== undefined && sent >= opts.failAfter) { c.error(new TypeError('network down')); return; }
          if (sent >= slice.length) { c.close(); return; }
          c.enqueue(slice.slice(sent, sent + chunk));
          sent += chunk;
        },
      });
      return new Response(stream, { status: honour && range > 0 ? 206 : 200 });
    }) as typeof fetch,
    openWriter: async (truncate) => {
      if (truncate) file = new Uint8Array(0);
      const w: ModelFileWriter = {
        startSize: file.length,
        write: async (c) => { const n = new Uint8Array(file.length + c.length); n.set(file); n.set(c, file.length); file = n; },
        close: async () => {},
        abort: async () => {},
      };
      return w;
    },
    readExisting: async () => (file.length ? new Blob([file]) : null),
    deleteFile: async () => { deleted = true; file = new Uint8Array(0); },
  };
  return { io, requests, file: () => file, deleted: () => deleted };
}

const spec = (extra: Partial<{ sha256: string; expectedSize: number }> = {}) => ({ url: 'https://huggingface.co/x/resolve/main/m.gguf', headers: {}, expectedSize: payload.length, sha256: sha, ...extra });

describe('runTransfer', () => {
  it('downloads and verifies a fresh file', async () => {
    const h = harness();
    const progress: number[] = [];
    await runTransfer(spec(), h.io, new AbortController().signal, (p) => progress.push(p.received));
    expect(h.file()).toEqual(payload);
    expect(h.requests[0]?.Range).toBeUndefined();
    expect(progress.at(-1)).toBe(payload.length);
  });

  it('resumes with a Range request and re-hashes the existing part', async () => {
    const h = harness({ existing: payload.slice(0, 4321) });
    await runTransfer(spec(), h.io, new AbortController().signal, () => {});
    expect(h.requests[0]?.Range).toBe('bytes=4321-');
    expect(h.file()).toEqual(payload);
  });

  it('restarts when the server ignores Range', async () => {
    const h = harness({ existing: payload.slice(0, 3000), honourRange: false });
    await runTransfer(spec(), h.io, new AbortController().signal, () => {});
    expect(h.file()).toEqual(payload);
  });

  it('skips the network when the file is already complete', async () => {
    const h = harness({ existing: payload });
    await runTransfer(spec(), h.io, new AbortController().signal, () => {});
    expect(h.requests).toHaveLength(0);
  });

  it('deletes the file on a checksum mismatch', async () => {
    const h = harness();
    await expect(runTransfer(spec({ sha256: 'ab'.repeat(32) }), h.io, new AbortController().signal, () => {}))
      .rejects.toMatchObject({ code: 'checksum' });
    expect(h.deleted()).toBe(true);
  });

  it('a corrupted partial file fails the checksum after resume', async () => {
    const bad = payload.slice(0, 5000);
    bad[10] = (bad[10] ?? 0) ^ 0xff;
    const h = harness({ existing: bad });
    await expect(runTransfer(spec(), h.io, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'checksum' });
  });

  it('pause keeps the partial file; cancel reports cancelled', async () => {
    const h = harness({ chunk: 500 });
    const c = new AbortController();
    let n = 0;
    const run = runTransfer(spec(), h.io, c.signal, () => { if (++n === 1) c.abort('pause'); });
    await expect(run).rejects.toMatchObject({ code: 'paused' });
    expect(h.deleted()).toBe(false);

    const c2 = new AbortController();
    c2.abort();
    await expect(runTransfer(spec(), harness().io, c2.signal, () => {})).rejects.toBeInstanceOf(TransferError);
  });

  it('a network drop is reported and the partial file stays for resume', async () => {
    const h = harness({ failAfter: 3000 });
    await expect(runTransfer(spec(), h.io, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'network' });
    expect(h.file().length).toBe(3000);
    expect(h.deleted()).toBe(false);
  });

  it('refuses a body larger than expected', async () => {
    const big = new Uint8Array(payload.length + 10);
    const h = harness({ body: big });
    await expect(runTransfer(spec({ sha256: undefined }), h.io, new AbortController().signal, () => {})).rejects.toMatchObject({ code: 'size' });
  });
});

describe('local model records', () => {
  it('builds opaque OPFS names and planned context from a catalog entry', () => {
    const m = catalog[0]!;
    const rec = recordForRequest(requestFromCatalog(m), 'abc123', 1);
    expect(rec.model.fileName).toBe('abc123-model.gguf');
    expect(rec.model.fileName).not.toContain(m.repo.split('/')[0]!);
    expect(rec.model.url).toBe(`https://huggingface.co/${m.repo}/resolve/main/${m.file}`);
    expect(rec.settings.contextLength).toBe(Math.min(m.contextLength, 4096));
    expect(rec.status).toBe('downloading');
  });

  it('requires agreement for gated or non-open Hugging Face licenses', () => {
    const file = { path: 'm-Q4_K_M.gguf', size: 1, isProjector: false, isSplitPart: false };
    const d = (licenseName: string | undefined, gated: boolean) => ({ summary: { id: 'o/r', downloads: 0, likes: 0, gated }, licenseName, files: [file] });
    expect(requestFromHF(d('apache-2.0', false), file).requiresAgreement).toBe(false);
    expect(requestFromHF(d('llama3.2', false), file).requiresAgreement).toBe(true);
    expect(requestFromHF(d(undefined, false), file).requiresAgreement).toBe(true);
    expect(requestFromHF(d('mit', true), file).requiresAgreement).toBe(true);
    expect(isOpenLicense('MIT')).toBe(true);
  });

  it('sanitizes settings', () => {
    const s = sanitizeSettings({ ...DEFAULT_MODEL_SETTINGS, contextLength: 1e9, temperature: -1, topK: Number.NaN, systemPrompt: '  ' }, 8192);
    expect(s.contextLength).toBe(8192);
    expect(s.temperature).toBe(0);
    expect(s.topK).toBe(DEFAULT_MODEL_SETTINGS.topK);
    expect(s.systemPrompt).toBeNull();
  });
});
