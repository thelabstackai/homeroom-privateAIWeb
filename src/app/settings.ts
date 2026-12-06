import { Observable } from './observable';
import { defaultSettings, T, type AppSettings, type SecretRecord } from './records';
import type { EncryptedStore } from '../core/db';

/** App preferences, kept in one encrypted record. */
export class SettingsStore extends Observable<AppSettings> {
  private constructor(private store: EncryptedStore, initial: AppSettings) {
    super(initial);
  }

  static async open(store: EncryptedStore, onboardingName?: string): Promise<SettingsStore> {
    let s = await store.get<AppSettings>(T.settings, 'settings');
    if (!s) {
      s = defaultSettings(onboardingName ?? '');
      await store.put(T.settings, s);
    }
    return new SettingsStore(store, { ...defaultSettings(), ...s });
  }

  async update(patch: Partial<Omit<AppSettings, 'id'>>): Promise<void> {
    const next = { ...this.state, ...patch };
    if (patch.displayName !== undefined) next.displayName = patch.displayName.trim().slice(0, 60);
    if (patch.memoryOverrideGB !== undefined && patch.memoryOverrideGB !== null) {
      next.memoryOverrideGB = Number.isFinite(patch.memoryOverrideGB) && patch.memoryOverrideGB > 0 ? Math.min(512, patch.memoryOverrideGB) : null;
    }
    await this.store.put(T.settings, next);
    this.set(next);
  }
}

/** The Hugging Face token: encrypted at rest, sent only to huggingface.co (see HuggingFaceClient.headersFor). */
export class HFTokenStore extends Observable<{ hasToken: boolean }> {
  private token: string | undefined;

  private constructor(private store: EncryptedStore, token: string | undefined) {
    super({ hasToken: !!token });
    this.token = token;
  }

  static async open(store: EncryptedStore): Promise<HFTokenStore> {
    return new HFTokenStore(store, (await store.get<SecretRecord>(T.secret, 'hfToken'))?.value);
  }

  get = (): string | undefined => this.token;

  async save(token: string | null): Promise<void> {
    const t = token?.trim();
    if (t) await this.store.put(T.secret, { id: 'hfToken', value: t } satisfies SecretRecord);
    else await this.store.delete(['hfToken']);
    this.token = t || undefined;
    this.set({ hasToken: !!this.token });
  }
}
