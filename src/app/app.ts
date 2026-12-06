// The app root: storage backend, vault, lock, engine, and the session while unlocked.

import { Observable } from './observable';
import { IDBBackend, type Backend } from '../core/db';
import { Vault } from '../core/vault';
import { LocalEngine } from '../core/local/engine';
import { deleteAllModelFiles } from '../core/models/opfs';
import { AppLock } from './lock';
import { Session } from './session';

export interface AppState {
  session: Session | null;
  /** Fatal startup problem (e.g. IndexedDB blocked in a private window). */
  fatal: string | null;
}

export class App extends Observable<AppState> {
  readonly engine = new LocalEngine();
  lock!: AppLock;
  private backend!: Backend;
  private vault!: Vault;

  constructor() {
    super({ session: null, fatal: null });
  }

  get session(): Session | null { return this.state.session; }

  async start(): Promise<void> {
    try {
      this.backend = await IDBBackend.open();
    } catch {
      this.set({ fatal: 'Homeroom needs browser storage (IndexedDB), which is blocked here. Private or incognito windows and some privacy settings disable it.' });
      return;
    }
    this.vault = new Vault(this.backend);
    this.lock = new AppLock(this.vault, {
      opened: async (dek, onboarding) => {
        this.state.session?.dispose();
        this.set({ session: await Session.open(this.backend, dek, this.engine, onboarding) });
      },
      closed: () => {
        this.state.session?.dispose();
        this.set({ session: null });
      },
      relockTimeoutSeconds: () => this.state.session?.settings.getState().relockTimeout ?? 0,
    });
    await this.lock.init();
    this.lock.attach();
  }

  /**
   * Reset Homeroom: erases chats, servers, tokens, the passcode, settings and downloaded models from this browser.
   */
  async reset(): Promise<void> {
    this.state.session?.dispose();
    this.set({ session: null });
    await this.engine.unload();
    await this.backend.destroy();
    await deleteAllModelFiles();
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* not available */ }
    if ('caches' in globalThis) {
      for (const key of await caches.keys()) await caches.delete(key);
    }
    // Reload: the app starts over at onboarding with an empty database.
    location.reload();
  }
}

export const app = new App();
