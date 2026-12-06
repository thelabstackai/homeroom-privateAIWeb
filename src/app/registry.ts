// All model sources behind one interface: the on-device engine plus the user's own Ollama / OpenAI-compatible servers.

import { Observable, newId } from './observable';
import { T, type ServerRecord } from './records';
import type { LocalLibrary } from './library';
import type { LocalEngine } from '../core/local/engine';
import type { EncryptedStore } from '../core/db';
import { LLMError, modelKey, type ChatDelta, type ChatMessage, type GenerationOptions, type LLMProvider, type ModelDescriptor, type RemoteServerConfig, type RemoteServerSecrets } from '../core/types';
import { makeRemoteProvider } from '../core/providers/remote';
import { validateBaseURL } from '../core/providers/remoteHttp';
import { totalModelBytes } from '../core/models/localModel';

export const LOCAL_PROVIDER_ID = 'local';

/** On-device models (wllama). Loads the requested model on demand. */
export class LocalProvider implements LLMProvider {
  readonly id = LOCAL_PROVIDER_ID;
  readonly displayName = 'On this device';
  readonly kind = 'local' as const;

  constructor(private library: LocalLibrary, private engine: LocalEngine) {}

  async listModels(): Promise<ModelDescriptor[]> {
    return this.library.ready().map((m) => ({
      key: modelKey(this.id, m.id),
      providerId: this.id,
      modelId: m.id,
      displayName: m.name,
      kind: 'local',
      supportsVision: !!m.mmproj,
      sizeBytes: totalModelBytes(m),
      quantization: m.quantization,
      contextLength: m.settings.contextLength,
      parameterSize: m.parameterSize,
    }));
  }

  async *streamChat(messages: ChatMessage[], model: ModelDescriptor, options: GenerationOptions, signal: AbortSignal): AsyncGenerator<ChatDelta> {
    const record = this.library.find(model.modelId);
    if (!record) throw new LLMError('modelNotFound', 'This model was deleted.');
    await this.library.ensureLoaded(record.id);
    if (signal.aborted) throw new LLMError('cancelled', 'Stopped.');
    const s = record.settings;
    const withSystem = messages[0]?.role === 'system' || !s.systemPrompt ? messages : [{ role: 'system' as const, content: s.systemPrompt }, ...messages];
    try {
      yield* this.engine.generate(withSystem, {
        temperature: s.temperature,
        topP: s.topP,
        topK: s.topK,
        minP: s.minP,
        repeatPenalty: s.repeatPenalty,
        maxTokens: s.maxTokens,
        ...options,
      }, signal);
    } finally {
      this.library.touch();
    }
  }
}

export interface RegistryState {
  servers: ServerRecord[];
  models: ModelDescriptor[];
  /** providerId → error from the last model list refresh. */
  errors: Record<string, string>;
  refreshing: boolean;
}

export interface ServerInput {
  name: string;
  baseURL: string;
  kind: 'ollama' | 'openai';
  auth: RemoteServerConfig['auth'];
  enabled: boolean;
  secrets: RemoteServerSecrets;
}

/** Normalizes what the user typed: adds https:// when no scheme, strips a trailing /v1 for OpenAI-compatible servers. */
export function normalizeServerURL(raw: string, kind: 'ollama' | 'openai', pageProtocol?: string): string {
  let text = raw.trim();
  if (!/^[a-z]+:\/\//i.test(text)) text = `https://${text}`;
  const url = validateBaseURL(text, pageProtocol);
  let path = url.pathname.replace(/\/+$/, '');
  if (kind === 'openai') path = path.replace(/\/v1$/i, '');
  return `${url.protocol}//${url.host}${path}`;
}

export class ProviderRegistry extends Observable<RegistryState> {
  readonly local: LocalProvider;
  private refreshSeq = 0;

  constructor(private store: EncryptedStore, library: LocalLibrary, engine: LocalEngine) {
    super({ servers: [], models: [], errors: {}, refreshing: false });
    this.local = new LocalProvider(library, engine);
    library.onChange = () => { void this.refresh(); };
  }

  async loadServers(): Promise<void> {
    const servers = (await this.store.list<ServerRecord>(T.server)).sort((a, b) => a.createdAt - b.createdAt);
    this.set({ servers });
  }

  providers(): LLMProvider[] {
    return [this.local, ...this.state.servers.filter((s) => s.enabled).map((s) => makeRemoteProvider(s, s.secrets))];
  }

  provider(id: string): LLMProvider | undefined {
    return this.providers().find((p) => p.id === id);
  }

  model(key: string | null | undefined): ModelDescriptor | undefined {
    return key ? this.state.models.find((m) => m.key === key) : undefined;
  }

  /** Reloads every provider's model list in parallel; one failing server doesn't hide the others. */
  async refresh(): Promise<void> {
    const seq = ++this.refreshSeq;
    this.set({ refreshing: true });
    const errors: Record<string, string> = {};
    const lists = await Promise.all(this.providers().map(async (p) => {
      try {
        return await p.listModels(AbortSignal.timeout(15_000));
      } catch (e) {
        errors[p.id] = e instanceof Error ? e.message : String(e);
        return [];
      }
    }));
    if (seq !== this.refreshSeq) return;
    this.set({ models: lists.flat(), errors, refreshing: false });
  }

  serverName(providerId: string): string {
    return providerId === LOCAL_PROVIDER_ID ? 'On this device' : this.state.servers.find((s) => s.id === providerId)?.name ?? 'Server';
  }

  private build(input: ServerInput, id: string, createdAt: number): ServerRecord {
    const name = input.name.trim();
    if (!name) throw new Error('Enter a name for the server.');
    const baseURL = normalizeServerURL(input.baseURL, input.kind);
    const s = input.secrets;
    if (input.auth === 'bearer' && !s.bearerToken?.trim()) throw new Error('Enter the API key / bearer token.');
    if (input.auth === 'cloudflareAccess' && (!s.cfAccessClientId?.trim() || !s.cfAccessClientSecret?.trim())) throw new Error('Enter the Cloudflare Access client ID and secret.');
    // Only keep the secrets that belong to the chosen auth method.
    const secrets: RemoteServerSecrets = input.auth === 'bearer' ? { bearerToken: s.bearerToken!.trim() }
      : input.auth === 'cloudflareAccess' ? { cfAccessClientId: s.cfAccessClientId!.trim(), cfAccessClientSecret: s.cfAccessClientSecret!.trim() } : {};
    return { id, name, baseURL, kind: input.kind, auth: input.auth, enabled: input.enabled, createdAt, secrets };
  }

  /** Validates and connects without saving. Returns the number of models found. */
  async test(input: ServerInput): Promise<number> {
    const record = this.build(input, 'test', Date.now());
    const models = await makeRemoteProvider(record, record.secrets).listModels(AbortSignal.timeout(15_000));
    return models.length;
  }

  async saveServer(input: ServerInput, existingId?: string): Promise<ServerRecord> {
    const existing = existingId ? this.state.servers.find((s) => s.id === existingId) : undefined;
    const record = this.build(input, existing?.id ?? newId(), existing?.createdAt ?? Date.now());
    await this.store.put(T.server, record, { sort: record.createdAt });
    await this.loadServers();
    void this.refresh();
    return record;
  }

  async deleteServer(id: string): Promise<void> {
    await this.store.delete([id]);
    await this.loadServers();
    void this.refresh();
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const s = this.state.servers.find((x) => x.id === id);
    if (!s) return;
    await this.store.put(T.server, { ...s, enabled }, { sort: s.createdAt });
    await this.loadServers();
    void this.refresh();
  }
}

