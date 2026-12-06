import { describe, expect, it } from 'vitest';
import { EncryptedStore, MemoryBackend } from '../core/db';
import { Vault } from '../core/vault';
import { generateDEK } from '../core/crypto';
import { LocalEngine } from '../core/local/engine';
import { AppLock } from './lock';
import { SettingsStore, HFTokenStore } from './settings';
import { LocalLibrary } from './library';
import { ProviderRegistry, normalizeServerURL } from './registry';
import { ChatController, ConversationsStore, titleFrom } from './chat';
import { PalsStore } from './pals';
import { fitToContext } from '../core/local/contextFit';
import type { ChatDelta, ChatMessage, LLMProvider, ModelDescriptor } from '../core/types';
import type { StoredMessage } from './records';

function lockHarness() {
  const backend = new MemoryBackend();
  let t = 1_000_000;
  let timeout = 0;
  const events: string[] = [];
  const lock = new AppLock(new Vault(backend, 1000, () => t), {
    opened: async (_dek, onboarding) => { events.push(onboarding ? `onboard:${onboarding.displayName}` : 'open'); },
    closed: () => { events.push('closed'); },
    relockTimeoutSeconds: () => timeout,
  }, () => t);
  return { lock, events, advance: (ms: number) => { t += ms; }, setTimeout: (s: number) => { timeout = s; } };
}

describe('AppLock', () => {
  it('onboards, locks on hide by default, and unlocks with the passcode', async () => {
    const h = lockHarness();
    await h.lock.init();
    expect(h.lock.getState().status).toBe('needsOnboarding');
    await h.lock.completeOnboarding({ displayName: ' Sam ', passcode: '482916', kind: 'numeric', enableBiometric: false });
    expect(h.lock.getState().status).toBe('unlocked');
    expect(h.events).toEqual(['onboard:Sam']);

    h.lock.didHide();
    expect(h.lock.getState().status).toBe('locked');
    expect(h.lock.getState().shielded).toBe(true);
    expect(h.events.at(-1)).toBe('closed');

    expect(await h.lock.unlock('000000')).toEqual({ status: 'wrong', remainingFreeAttempts: 4 });
    expect((await h.lock.unlock('482916')).status).toBe('success');
    expect(h.lock.getState().status).toBe('unlocked');
  });

  it('relocks only after the timeout elapses', async () => {
    const h = lockHarness();
    await h.lock.init();
    await h.lock.completeOnboarding({ displayName: 'A', passcode: '482916', kind: 'numeric', enableBiometric: false });
    h.setTimeout(300);
    h.lock.didHide();
    h.advance(60_000);
    h.lock.didShow();
    expect(h.lock.getState().status).toBe('unlocked');
    h.lock.didHide();
    h.advance(301_000);
    h.lock.didShow();
    expect(h.lock.getState().status).toBe('locked');
  });

  it('a picker grace window avoids an immediate lock, but not a long absence', async () => {
    const h = lockHarness();
    await h.lock.init();
    await h.lock.completeOnboarding({ displayName: 'A', passcode: '482916', kind: 'numeric', enableBiometric: false });
    h.lock.expectExternalUI();
    h.lock.didHide();
    expect(h.lock.getState().status).toBe('unlocked');
    h.advance(10_000);
    h.lock.didShow();
    expect(h.lock.getState().status).toBe('unlocked');
    // Grace is single-use.
    h.lock.didHide();
    expect(h.lock.getState().status).toBe('locked');

    expect((await h.lock.unlock('482916')).status).toBe('success');
    h.lock.expectExternalUI();
    h.lock.didHide();
    h.advance(AppLock.PICKER_GRACE_MS + 1);
    h.lock.didShow();
    expect(h.lock.getState().status).toBe('locked');
  });

  it('a new instance on an existing vault starts locked', async () => {
    const backend = new MemoryBackend();
    const hooks = { opened: async () => {}, closed: () => {}, relockTimeoutSeconds: () => 0 };
    const a = new AppLock(new Vault(backend, 1000), hooks);
    await a.init();
    await a.completeOnboarding({ displayName: 'A', passcode: '482916', kind: 'numeric', enableBiometric: false });
    const b = new AppLock(new Vault(backend, 1000), hooks);
    await b.init();
    expect(b.getState().status).toBe('locked');
  });
});

/** A provider that streams a scripted reply, honouring abort. */
class FakeProvider implements LLMProvider {
  readonly id = 'srv';
  readonly displayName = 'Fake';
  readonly kind = 'ollama' as const;
  seen: ChatMessage[][] = [];
  constructor(private reply: string[], private delayMs = 0) {}
  async listModels(): Promise<ModelDescriptor[]> { return [fakeModel]; }
  async *streamChat(messages: ChatMessage[], _m: ModelDescriptor, _o: unknown, signal: AbortSignal): AsyncGenerator<ChatDelta> {
    this.seen.push(messages);
    for (const part of this.reply) {
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
      if (signal.aborted) throw new Error('aborted');
      yield { type: 'text', text: part };
    }
    yield { type: 'done', stats: { completionTokens: this.reply.length } };
  }
}

const fakeModel: ModelDescriptor = { key: 'srv::m', providerId: 'srv', modelId: 'm', displayName: 'Fake M', kind: 'ollama', supportsVision: false };

async function chatHarness(provider: LLMProvider) {
  const backend = new MemoryBackend();
  const store = new EncryptedStore(backend, await generateDEK());
  const settings = await SettingsStore.open(store, 'Sam');
  const library = new LocalLibrary(store, new LocalEngine(), () => 8, () => 0);
  const registry = new ProviderRegistry(store, library, new LocalEngine());
  registry.provider = () => provider;
  registry.model = (key) => (key === fakeModel.key ? fakeModel : undefined);
  const conversations = new ConversationsStore(store);
  const pals = new PalsStore(store);
  await settings.update({ defaultModelKey: fakeModel.key });
  return { backend, store, settings, registry, conversations, pals };
}

describe('Chat', () => {
  it('streams a reply, titles the chat, and stores everything encrypted', async () => {
    const provider = new FakeProvider(['Hel', 'lo ', 'there']);
    const h = await chatHarness(provider);
    const conv = await h.conversations.create();
    const chat = new ChatController(h.store, h.conversations, h.registry, h.settings, h.pals, conv.id);
    await chat.load();
    expect(chat.getState().modelKey).toBe(fakeModel.key);
    expect(await chat.send('  Plan a secret trip to Lisbon  ')).toBe(true);

    const msgs = chat.getState().messages;
    expect(msgs.map((m) => [m.role, m.content])).toEqual([['user', 'Plan a secret trip to Lisbon'], ['assistant', 'Hello there']]);
    expect(msgs[1]?.modelName).toBe('Fake M');
    expect(h.conversations.find(conv.id)?.title).toBe('Plan a secret trip to Lisbon');

    // Reloaded from storage.
    const again = new ChatController(h.store, h.conversations, h.registry, h.settings, h.pals, conv.id);
    await again.load();
    expect(again.getState().messages.map((m) => m.content)).toEqual(['Plan a secret trip to Lisbon', 'Hello there']);

    // Nothing readable at rest.
    const raw = JSON.stringify([...(await h.backend.rowsByType('message')), ...(await h.backend.rowsByType('conversation'))].map((r) => Array.from(r.ct)));
    const bytes = new Uint8Array(JSON.parse(raw).flat());
    expect(new TextDecoder().decode(bytes)).not.toContain('Lisbon');
  });

  it('includes the pal system prompt and supports regenerate', async () => {
    const provider = new FakeProvider(['ok']);
    const h = await chatHarness(provider);
    const pal = await h.pals.save({ name: 'Chef', emoji: '👩‍🍳', systemPrompt: 'You are a chef.', defaultModelKey: null });
    const conv = await h.conversations.create({ palId: pal.id });
    const chat = new ChatController(h.store, h.conversations, h.registry, h.settings, h.pals, conv.id);
    await chat.load();
    await chat.send('Soup?');
    expect(provider.seen[0]?.[0]).toEqual({ role: 'system', content: 'You are a chef.' });
    await chat.regenerate();
    expect(chat.getState().messages).toHaveLength(2);
    expect(provider.seen).toHaveLength(2);
  });

  it('stop keeps the partial reply; delete removes the conversation and its messages', async () => {
    const provider = new FakeProvider(['a', 'b', 'c', 'd', 'e'], 15);
    const h = await chatHarness(provider);
    const conv = await h.conversations.create();
    const chat = new ChatController(h.store, h.conversations, h.registry, h.settings, h.pals, conv.id);
    await chat.load();
    const sending = chat.send('hi');
    await new Promise((r) => setTimeout(r, 40));
    chat.stop();
    await sending;
    const reply = chat.getState().messages[1] as StoredMessage;
    expect(reply.content.length).toBeGreaterThan(0);
    expect(reply.content.length).toBeLessThan(5);
    expect(reply.error).toBeNull();
    expect(chat.getState().streamingId).toBeNull();

    await h.conversations.delete(conv.id);
    expect(await h.backend.rowsByType('message')).toHaveLength(0);
    expect(h.conversations.getState().conversations).toHaveLength(0);
  });

  it('refuses images for a text-only model', async () => {
    const h = await chatHarness(new FakeProvider(['x']));
    const conv = await h.conversations.create();
    const chat = new ChatController(h.store, h.conversations, h.registry, h.settings, h.pals, conv.id);
    await chat.load();
    (chat as unknown as { set(p: object): void }).set({ pendingImages: [{ id: 'i', bytes: new Uint8Array([1]) }] });
    expect(await chat.send('what is this')).toBe(false);
    expect(chat.getState().error).toMatch(/can’t read images/);
  });

  it('titles', () => {
    expect(titleFrom('   ')).toBe('New chat');
    expect(titleFrom('a'.repeat(60))).toHaveLength(41);
  });
});

describe('Servers and secrets', () => {
  it('normalizes URLs and enforces browser rules', () => {
    expect(normalizeServerURL('my-vllm.example.com/v1/', 'openai', 'https:')).toBe('https://my-vllm.example.com');
    expect(normalizeServerURL('http://localhost:11434', 'ollama', 'https:')).toBe('http://localhost:11434');
    expect(() => normalizeServerURL('http://192.168.1.20:11434', 'ollama', 'https:')).toThrow(/HTTPS/);
    expect(normalizeServerURL('http://192.168.1.20:11434', 'ollama', 'http:')).toBe('http://192.168.1.20:11434');
  });

  it('stores server secrets and the HF token encrypted, only for the chosen auth', async () => {
    const backend = new MemoryBackend();
    const store = new EncryptedStore(backend, await generateDEK());
    const library = new LocalLibrary(store, new LocalEngine(), () => 8, () => 0);
    const registry = new ProviderRegistry(store, library, new LocalEngine());
    const saved = await registry.saveServer({
      name: 'Home', baseURL: 'https://ollama.example.com', kind: 'ollama', auth: 'bearer', enabled: true,
      secrets: { bearerToken: 'tok-SECRET-123', cfAccessClientId: 'leftover' },
    });
    expect(saved.secrets).toEqual({ bearerToken: 'tok-SECRET-123' });
    await expect(registry.saveServer({ name: 'x', baseURL: 'https://a.example.com', kind: 'ollama', auth: 'bearer', enabled: true, secrets: {} })).rejects.toThrow(/token/);

    const hf = await HFTokenStore.open(store);
    await hf.save('hf_SECRETTOKEN');
    expect((await HFTokenStore.open(store)).get()).toBe('hf_SECRETTOKEN');

    const all = [...(await backend.rowsByType('server')), ...(await backend.rowsByType('secret'))];
    const text = new TextDecoder().decode(new Uint8Array(all.flatMap((r) => Array.from(r.ct))));
    expect(text).not.toContain('SECRET');
    await hf.save(null);
    expect((await HFTokenStore.open(store)).get()).toBeUndefined();
  });
});

describe('fitToContext', () => {
  const m = (role: ChatMessage['role'], n: number): ChatMessage => ({ role, content: 'x'.repeat(n) });
  it('drops the oldest turns but keeps system and the latest message', () => {
    const msgs = [m('system', 30), m('user', 3000), m('assistant', 3000), m('user', 300), m('assistant', 300), m('user', 30)];
    const out = fitToContext(msgs, 1024, 512);
    expect(out[0]?.role).toBe('system');
    expect(out.at(-1)).toBe(msgs.at(-1));
    expect(out).toHaveLength(4);
    expect(out[1]?.role).toBe('user');
  });
  it('throws contextOverflow when the last message alone is too long', () => {
    expect(() => fitToContext([m('user', 10_000)], 1024, 256)).toThrow(/context window/);
  });
});
