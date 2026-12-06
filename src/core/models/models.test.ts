import { describe, expect, it } from 'vitest';
import { catalog } from './catalog';
import { readGGUF } from './gguf';
import { HuggingFaceClient, isHuggingFaceHost, quantFromName, resolveURL } from './hf';
import { estimateMemory } from './memoryFit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const nodeFs = 'node:fs/promises';

async function fileBlob(path: string): Promise<Blob> {
  const fs = await import(/* @vite-ignore */ nodeFs);
  const handle = await fs.open(path, 'r');
  const buf = new Uint8Array(16 * 1024 * 1024);
  const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
  await handle.close();
  return new Blob([buf.subarray(0, bytesRead)]);
}

describe('memory fit', () => {
  it('matches the iPhone thresholds', () => {
    expect(estimateMemory(491e6, 0, 4096, 8).verdict).toBe('fits');
    expect(estimateMemory(3e9, 0, 4096, 6).verdict).toBe('tight');
    expect(estimateMemory(4.5e9, 0, 4096, 6).verdict).toBe('wontFit');
  });
});

describe('hf helpers', () => {
  it('builds URLs and scopes the token', () => {
    expect(resolveURL('a/b', 'dir/x y.gguf')).toBe('https://huggingface.co/a/b/resolve/main/dir/x%20y.gguf');
    expect(() => resolveURL('../evil', 'x.gguf')).toThrow();
    expect(isHuggingFaceHost('https://huggingface.co/x')).toBe(true);
    expect(isHuggingFaceHost('https://huggingface.co.evil.com/x')).toBe(false);
    const hf = new HuggingFaceClient(() => 'hf_secret');
    expect(hf.headersFor('https://huggingface.co/api/models')).toEqual({ Authorization: 'Bearer hf_secret' });
    expect(hf.headersFor('https://cdn-lfs.hf.co/x')).toEqual({});
    expect(quantFromName('model-Q4_K_M.gguf')).toBe('Q4_K_M');
    expect(catalog.length).toBeGreaterThanOrEqual(10);
    expect(catalog.some((m) => m.mmproj)).toBe(true);
  });
});

describe.skipIf(!env.HOMEROOM_TEST_MODEL)('gguf (real files)', () => {
  it('reads a model and a projector', async () => {
    const m = await readGGUF(await fileBlob(env.HOMEROOM_TEST_MODEL!));
    expect(m.architecture).toBe('qwen2');
    expect(m.contextLength).toBeGreaterThan(1000);
    expect(m.isProjector).toBe(false);
    expect(m.quantization).toBeTruthy();
    if (env.HOMEROOM_TEST_MMPROJ) expect((await readGGUF(await fileBlob(env.HOMEROOM_TEST_MMPROJ))).isProjector).toBe(true);
  });
});

describe.skipIf(!env.HOMEROOM_TEST_NETWORK)('hugging face (live)', () => {
  it('search + repo detail with sha256 matching the catalog', async () => {
    const hf = new HuggingFaceClient(() => undefined);
    const results = await hf.search('qwen2.5 0.5b instruct');
    expect(results.length).toBeGreaterThan(0);
    const entry = catalog.find((m) => m.id === 'qwen2.5-0.5b-q4km')!;
    const detail = await hf.repoDetail(entry.repo);
    const file = detail.files.find((f) => f.path === entry.file)!;
    expect(file.size).toBe(entry.sizeBytes);
    expect(file.sha256).toBe(entry.sha256);
  }, 60_000);
});
