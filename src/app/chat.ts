// Conversations list and the chat controller (one per open conversation).

import { Observable, newId } from './observable';
import { T, type Conversation, type Pal, type StoredMessage } from './records';
import type { EncryptedStore } from '../core/db';
import type { ProviderRegistry } from './registry';
import type { SettingsStore } from './settings';
import type { PalsStore } from './pals';
import { LLMError, type ChatMessage, type ModelDescriptor } from '../core/types';
import { MAX_IMAGES_PER_MESSAGE, processImage } from './images';

export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return 'New chat';
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()}…` : line;
}

export class ConversationsStore extends Observable<{ conversations: Conversation[] }> {
  constructor(private store: EncryptedStore) {
    super({ conversations: [] });
  }

  async reload(): Promise<void> {
    const list = await this.store.list<Conversation>(T.conversation);
    this.set({ conversations: list.sort((a, b) => b.updatedAt - a.updatedAt) });
  }

  find(id: string): Conversation | undefined {
    return this.state.conversations.find((c) => c.id === id);
  }

  async create(opts: { palId?: string | null; modelKey?: string | null } = {}): Promise<Conversation> {
    const now = Date.now();
    const c: Conversation = { id: newId(), title: 'New chat', createdAt: now, updatedAt: now, lastModelKey: opts.modelKey ?? null, palId: opts.palId ?? null };
    await this.save(c);
    return c;
  }

  async save(c: Conversation): Promise<void> {
    await this.store.put(T.conversation, c, { sort: c.updatedAt });
    await this.reload();
  }

  async rename(id: string, title: string): Promise<void> {
    const c = this.find(id);
    const t = title.trim().slice(0, 100);
    if (c && t) await this.save({ ...c, title: t });
  }

  /** Deletes the conversation, its messages and their images. */
  async delete(id: string): Promise<void> {
    const messages = await this.store.children<StoredMessage>(T.message, id);
    const imageIds = messages.flatMap((m) => m.imageIds);
    await this.store.delete([...imageIds, ...messages.map((m) => m.id), id]);
    await this.reload();
  }

  async deleteAll(): Promise<void> {
    for (const c of this.state.conversations) await this.delete(c.id);
  }

  filtered(search: string): Conversation[] {
    const q = search.trim().toLowerCase();
    return q ? this.state.conversations.filter((c) => c.title.toLowerCase().includes(q)) : this.state.conversations;
  }
}

export interface PendingImage {
  id: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface ChatState {
  conversation: Conversation | null;
  messages: StoredMessage[];
  /** Id of the assistant message being generated. */
  streamingId: string | null;
  /** Loading the on-device model before the first token. */
  preparing: boolean;
  error: string | null;
  pendingImages: PendingImage[];
  modelKey: string | null;
}

export class ChatController extends Observable<ChatState> {
  private abort: AbortController | null = null;
  private lastSave = 0;
  private imageCache = new Map<string, Uint8Array<ArrayBuffer>>();

  constructor(
    private store: EncryptedStore,
    private conversations: ConversationsStore,
    private registry: ProviderRegistry,
    private settings: SettingsStore,
    private pals: PalsStore,
    private conversationId: string,
  ) {
    super({ conversation: null, messages: [], streamingId: null, preparing: false, error: null, pendingImages: [], modelKey: null });
  }

  async load(): Promise<void> {
    const conversation = this.conversations.find(this.conversationId) ?? (await this.store.get<Conversation>(T.conversation, this.conversationId)) ?? null;
    const messages = (await this.store.children<StoredMessage>(T.message, this.conversationId)).sort((a, b) => a.createdAt - b.createdAt);
    const pal = conversation?.palId ? this.pals.find(conversation.palId) : undefined;
    const modelKey = conversation?.lastModelKey ?? pal?.defaultModelKey ?? this.settings.getState().defaultModelKey ?? this.registry.getState().models[0]?.key ?? null;
    this.set({ conversation, messages, modelKey });
  }

  /** Picks up title changes made through the conversations store (keeps messages and any running reply). */
  refreshConversation(): void {
    const c = this.conversations.find(this.conversationId);
    if (c) this.set({ conversation: { ...c, lastModelKey: this.state.conversation?.lastModelKey ?? c.lastModelKey } });
  }

  get pal(): Pal | undefined {
    const id = this.state.conversation?.palId;
    return id ? this.pals.find(id) : undefined;
  }

  model(): ModelDescriptor | undefined {
    return this.registry.model(this.state.modelKey);
  }

  async selectModel(key: string): Promise<void> {
    this.set({ modelKey: key, error: null });
    const c = this.state.conversation;
    if (c) {
      const next = { ...c, lastModelKey: key };
      await this.conversations.save(next);
      this.set({ conversation: next });
    }
  }

  async addImage(file: Blob): Promise<void> {
    if (this.state.pendingImages.length >= MAX_IMAGES_PER_MESSAGE) {
      this.set({ error: `You can attach up to ${MAX_IMAGES_PER_MESSAGE} images.` });
      return;
    }
    try {
      const bytes = await processImage(file);
      this.set({ pendingImages: [...this.state.pendingImages, { id: newId(), bytes }], error: null });
    } catch (e) {
      this.set({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  removeImage(id: string): void {
    this.set({ pendingImages: this.state.pendingImages.filter((i) => i.id !== id) });
  }

  async image(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const cached = this.imageCache.get(id);
    if (cached) return cached;
    const bytes = await this.store.getBytes(id);
    if (bytes) this.imageCache.set(id, bytes);
    return bytes;
  }

  dismissError(): void { this.set({ error: null }); }

  get isBusy(): boolean { return this.state.streamingId !== null; }

  // ---- sending ----

  async send(text: string): Promise<boolean> {
    const content = text.trim();
    const images = this.state.pendingImages;
    if ((!content && !images.length) || this.isBusy) return false;
    const model = this.model();
    if (!model) {
      this.set({ error: 'Choose a model first. Download one under Models, or add a server.' });
      return false;
    }
    if (images.length && !model.supportsVision) {
      this.set({ error: `${model.displayName} can’t read images. Choose a vision model or remove the images.` });
      return false;
    }
    const c = this.state.conversation;
    if (!c) return false;
    for (const img of images) {
      await this.store.putBytes(img.id, img.bytes, this.conversationId);
      this.imageCache.set(img.id, img.bytes);
    }
    const user: StoredMessage = {
      id: newId(), conversationId: c.id, role: 'user', content, reasoning: '', createdAt: Date.now(),
      modelKey: null, modelName: null, imageIds: images.map((i) => i.id), stats: null, error: null,
    };
    await this.persist(user);
    const isFirst = !this.state.messages.some((m) => m.role === 'user');
    this.set({ messages: [...this.state.messages, user], pendingImages: [], error: null });
    if (isFirst) {
      const next = { ...c, title: titleFrom(content || 'Image'), updatedAt: Date.now() };
      await this.conversations.save(next);
      this.set({ conversation: next });
    }
    await this.generate(model);
    return true;
  }

  /** Re-runs the last reply. */
  async regenerate(): Promise<void> {
    if (this.isBusy) return;
    const model = this.model();
    if (!model) { this.set({ error: 'Choose a model first.' }); return; }
    const last = this.state.messages.at(-1);
    if (last?.role === 'assistant') {
      await this.store.delete([last.id]);
      this.set({ messages: this.state.messages.slice(0, -1) });
    }
    if (this.state.messages.at(-1)?.role !== 'user') return;
    await this.generate(model);
  }

  stop(): void {
    this.abort?.abort();
  }

  async deleteMessage(id: string): Promise<void> {
    if (this.isBusy) return;
    const m = this.state.messages.find((x) => x.id === id);
    if (!m) return;
    await this.store.delete([...m.imageIds, m.id]);
    this.set({ messages: this.state.messages.filter((x) => x.id !== id) });
  }

  private async persist(m: StoredMessage): Promise<void> {
    await this.store.put(T.message, m, { parent: m.conversationId, sort: m.createdAt });
  }

  private async history(): Promise<ChatMessage[]> {
    const out: ChatMessage[] = [];
    const system = this.pal?.systemPrompt.trim();
    if (system) out.push({ role: 'system', content: system });
    for (const m of this.state.messages) {
      if (m.role === 'assistant' && (m.error || !m.content)) continue;
      const images = [];
      for (const id of m.imageIds) {
        const data = await this.image(id);
        if (data) images.push({ data, mimeType: 'image/jpeg' });
      }
      out.push({ role: m.role, content: m.content, ...(images.length ? { images } : {}) });
    }
    return out;
  }

  private async generate(model: ModelDescriptor): Promise<void> {
    const provider = this.registry.provider(model.providerId);
    const c = this.state.conversation!;
    const reply: StoredMessage = {
      id: newId(), conversationId: c.id, role: 'assistant', content: '', reasoning: '', createdAt: Date.now() + 1,
      modelKey: model.key, modelName: model.displayName, imageIds: [], stats: null, error: null,
    };
    this.abort = new AbortController();
    const signal = this.abort.signal;
    this.set({ messages: [...this.state.messages, reply], streamingId: reply.id, preparing: model.kind === 'local', error: null });
    let current = reply;
    const update = (patch: Partial<StoredMessage>) => {
      current = { ...current, ...patch };
      this.set({ messages: this.state.messages.map((m) => (m.id === current.id ? current : m)) });
    };
    try {
      if (!provider) throw new LLMError('modelNotFound', 'This model’s server was removed or disabled.');
      const history = await this.history();
      for await (const d of provider.streamChat(history, model, {}, signal)) {
        if (this.state.preparing) this.set({ preparing: false });
        if (d.type === 'text') update({ content: current.content + d.text });
        else if (d.type === 'reasoning') update({ reasoning: current.reasoning + d.text });
        else update({ stats: d.stats });
        if (Date.now() - this.lastSave > 1500) {
          this.lastSave = Date.now();
          void this.persist(current);
        }
      }
    } catch (e) {
      const cancelled = signal.aborted || (e instanceof LLMError && e.code === 'cancelled');
      if (!cancelled) {
        const message = e instanceof Error ? e.message : String(e);
        update({ error: message });
        this.set({ error: message });
      }
    } finally {
      if (!current.content && !current.reasoning && !current.error) {
        // Stopped before any output: drop the empty bubble.
        this.set({ messages: this.state.messages.filter((m) => m.id !== current.id) });
        await this.store.delete([current.id]);
      } else {
        await this.persist(current);
      }
      this.abort = null;
      this.set({ streamingId: null, preparing: false });
      const latest = this.conversations.find(c.id) ?? c;
      await this.conversations.save({ ...latest, updatedAt: Date.now(), lastModelKey: model.key });
    }
  }

  dispose(): void {
    this.abort?.abort();
    this.imageCache.clear();
  }
}
