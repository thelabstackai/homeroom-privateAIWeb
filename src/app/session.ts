// Everything that needs the data key. Created on unlock, disposed on lock.

import { EncryptedStore, type Backend } from '../core/db';
import type { LocalEngine } from '../core/local/engine';
import { detectDevice, type DeviceInfo } from '../core/models/device';
import { HuggingFaceClient } from '../core/models/hf';
import { SettingsStore, HFTokenStore } from './settings';
import { LocalLibrary } from './library';
import { DownloadCoordinator } from './downloads';
import { ProviderRegistry } from './registry';
import { ChatController, ConversationsStore } from './chat';
import { PalsStore } from './pals';
import { BenchmarkStore } from './benchmarks';

export class Session {
  private disposed = false;
  private unsubscribers: Array<() => void> = [];
  readonly chats = new Map<string, ChatController>();
  private chatLoads = new Map<string, Promise<ChatController>>();

  private constructor(
    readonly store: EncryptedStore,
    readonly settings: SettingsStore,
    readonly hfToken: HFTokenStore,
    readonly hf: HuggingFaceClient,
    readonly library: LocalLibrary,
    readonly downloads: DownloadCoordinator,
    readonly registry: ProviderRegistry,
    readonly conversations: ConversationsStore,
    readonly pals: PalsStore,
    readonly benchmarks: BenchmarkStore,
    private deviceInfo: { current: DeviceInfo },
  ) {}

  get device(): DeviceInfo { return this.deviceInfo.current; }

  static async open(backend: Backend, dek: CryptoKey, engine: LocalEngine, onboarding?: { displayName: string }): Promise<Session> {
    const store = new EncryptedStore(backend, dek);
    const settings = await SettingsStore.open(store, onboarding?.displayName);
    const deviceInfo = { current: await detectDevice(settings.getState().memoryOverrideGB) };
    const hfToken = await HFTokenStore.open(store);
    const hf = new HuggingFaceClient(hfToken.get);
    const memoryGB = () => deviceInfo.current.memoryGB;
    const library = new LocalLibrary(store, engine, memoryGB, () => settings.getState().autoUnloadMinutes);
    const downloads = new DownloadCoordinator(library, hf, memoryGB);
    const registry = new ProviderRegistry(store, library, engine);
    const conversations = new ConversationsStore(store);
    const pals = new PalsStore(store);
    const benchmarks = new BenchmarkStore(store, library, engine, () => deviceInfo.current);

    await Promise.all([library.reload(), registry.loadServers(), conversations.reload(), pals.reload(), benchmarks.reload()]);
    const session = new Session(store, settings, hfToken, hf, library, downloads, registry, conversations, pals, benchmarks, deviceInfo);

    // Memory override changes the RAM verdicts.
    let lastOverride = settings.getState().memoryOverrideGB;
    session.unsubscribers.push(settings.subscribe(() => {
      const o = settings.getState().memoryOverrideGB;
      if (o !== lastOverride) {
        lastOverride = o;
        void detectDevice(o).then((d) => { deviceInfo.current = d; });
      }
    }));

    void registry.refresh();
    void downloads.restore();
    return session;
  }

  /** One controller per conversation, kept while unlocked so a reply keeps streaming when you switch chats. */
  chat(conversationId: string): Promise<ChatController> {
    // Cache the loading promise, not the bare controller: concurrent callers must all wait for load().
    let p = this.chatLoads.get(conversationId);
    if (!p) {
      const c = new ChatController(this.store, this.conversations, this.registry, this.settings, this.pals, conversationId);
      this.chats.set(conversationId, c);
      p = c.load().then(() => c);
      p.catch(() => { this.chats.delete(conversationId); this.chatLoads.delete(conversationId); });
      this.chatLoads.set(conversationId, p);
    }
    return p;
  }

  async deleteConversation(id: string): Promise<void> {
    this.chats.get(id)?.dispose();
    this.chats.delete(id);
    this.chatLoads.delete(id);
    await this.conversations.delete(id);
  }

  get isDisposed(): boolean { return this.disposed; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.chats.forEach((c) => c.dispose());
    this.chats.clear();
    this.chatLoads.clear();
    this.downloads.dispose();
    this.benchmarks.cancel();
    this.library.dispose();
    this.unsubscribers.forEach((u) => u());
  }
}
