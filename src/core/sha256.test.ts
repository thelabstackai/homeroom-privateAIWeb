import { describe, expect, it } from 'vitest';
import { SHA256 } from './sha256';

const hex = (s: string) => new SHA256().update(new TextEncoder().encode(s)).digestHex();

describe('SHA256', () => {
  it('matches FIPS vectors', () => {
    expect(hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex('hello world\n')).toBe('a948904f2f0f479b8f8197694b30184b0d2ed1c1cd2a1ec0fb85d299a192a447');
  });

  it('is chunking-independent and matches WebCrypto for varied sizes', async () => {
    for (const size of [55, 56, 63, 64, 65, 1000, 123_457]) {
      const data = new Uint8Array(size).map((_, i) => (i * 31 + size) & 0xff);
      const expected = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');
      const h = new SHA256();
      for (let i = 0; i < size; i += 7 + (i % 50)) h.update(data.subarray(i, Math.min(size, i + 7 + (i % 50))));
      expect(h.digestHex()).toBe(expected);
      expect(new SHA256().update(data).digestHex()).toBe(expected);
    }
  });
});
