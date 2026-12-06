import { describe, expect, it } from 'vitest';
import type { ChatDelta, RemoteServerConfig } from '../types';
import { makeRemoteProvider } from './remote';
import { endpoint, validateBaseURL } from './remoteHttp';
import { sseData, ThinkTagParser } from './stream';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

function streamOf(...parts: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(enc.encode(p))); c.close(); } });
}

describe('stream parsing', () => {
  it('splits think tags across chunks', () => {
    const p = new ThinkTagParser();
    const out = [...p.feed('Hi <th'), ...p.feed('ink>plan</thi'), ...p.feed('nk>Answer'), ...p.flush()];
    expect(out.filter((d) => d.type === 'reasoning').map((d) => d.text).join('')).toBe('plan');
    expect(out.filter((d) => d.type === 'text').map((d) => d.text).join('')).toBe('Hi Answer');
  });

  it('parses SSE with CRLF and split events', async () => {
    const got: string[] = [];
    for await (const d of sseData(streamOf('data: {"a":1}\r\n\r\nda', 'ta: [DONE]\n\n'))) got.push(d);
    expect(got).toEqual(['{"a":1}', '[DONE]']);
  });
});

describe('URL rules', () => {
  it('enforces HTTPS from an HTTPS page except loopback', () => {
    expect(validateBaseURL('https://x.example.com', 'https:').hostname).toBe('x.example.com');
    expect(validateBaseURL('http://localhost:11434', 'https:').port).toBe('11434');
    expect(() => validateBaseURL('http://192.168.1.5:11434', 'https:')).toThrow(/HTTPS/);
    expect(validateBaseURL('http://192.168.1.5:11434', 'http:').hostname).toBe('192.168.1.5');
    expect(() => validateBaseURL('https://user:pw@x.com', 'https:')).toThrow(/credentials/);
    expect(endpoint('https://h.com/proxy/', '/v1/models')).toBe('https://h.com/proxy/v1/models');
  });
});

const ollama = env.HOMEROOM_TEST_OLLAMA;
const model = env.HOMEROOM_TEST_OLLAMA_MODEL;

describe.skipIf(!ollama || !model)('live server', () => {
  for (const kind of ['ollama', 'openai'] as const) {
    it(`${kind}: lists models and streams a reply`, async () => {
      const config: RemoteServerConfig = { id: 'srv', name: 'Test', baseURL: ollama!, kind, auth: 'none' };
      const provider = makeRemoteProvider(config);
      const models = await provider.listModels();
      const m = models.find((x) => x.modelId === model);
      expect(m).toBeTruthy();
      const deltas: ChatDelta[] = [];
      for await (const d of provider.streamChat([{ role: 'user', content: 'Reply with just the word: pong' }], m!, { maxTokens: 64, temperature: 0 }, new AbortController().signal)) deltas.push(d);
      const text = deltas.filter((d) => d.type === 'text').map((d) => (d as { text: string }).text).join('');
      expect(text.toLowerCase()).toContain('pong');
      expect(deltas.at(-1)?.type).toBe('done');
    }, 120_000);
  }

  it('cancels mid-stream', async () => {
    const provider = makeRemoteProvider({ id: 'srv', name: 'Test', baseURL: ollama!, kind: 'ollama', auth: 'none' });
    const m = (await provider.listModels()).find((x) => x.modelId === model)!;
    const ac = new AbortController();
    let n = 0;
    await expect((async () => {
      for await (const d of provider.streamChat([{ role: 'user', content: 'Count from 1 to 500.' }], m, {}, ac.signal)) {
        if (d.type === 'text' && ++n === 3) ac.abort();
      }
    })()).rejects.toThrow(/Cancelled/);
  }, 120_000);
});
