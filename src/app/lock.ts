// App lock: onboarding, unlock (passcode or biometrics), relock when hidden, privacy shield.
// The data key exists only in memory while unlocked; reloading the page always starts locked.

import { Observable } from './observable';
import type { Vault } from '../core/vault';
import type { PasscodeKind } from '../core/security';
import { fromBase64 } from '../core/crypto';
import { biometricAvailable, BiometricError, evaluate, registerBiometric } from '../core/webauthn';

export type LockStatus = 'loading' | 'needsOnboarding' | 'locked' | 'unlocked';

export interface LockState {
  status: LockStatus;
  passcodeKind: PasscodeKind;
  biometricEnabled: boolean;
  biometricAvailable: boolean;
  lockoutRemainingMs: number;
  /** True while the page is hidden or unfocused: the UI covers its content. */
  shielded: boolean;
}

export type UnlockOutcome =
  | { status: 'success' }
  | { status: 'wrong'; remainingFreeAttempts: number }
  | { status: 'lockedOut'; remainingMs: number };

export interface LockHooks {
  /** Called with the data key after any successful unlock or onboarding. */
  opened(dek: CryptoKey, onboarding?: { displayName: string }): Promise<void>;
  /** Called when the app locks; must drop every reference to the data key. */
  closed(): void;
  relockTimeoutSeconds(): number;
}

export class AppLock extends Observable<LockState> {
  private hiddenAt: number | null = null;
  private dek: CryptoKey | null = null;
  private graceUntil = 0;
  private hiddenWithGrace = false;
  static readonly PICKER_GRACE_MS = 120_000;

  constructor(private vault: Vault, private hooks: LockHooks, private now: () => number = Date.now) {
    super({ status: 'loading', passcodeKind: 'numeric', biometricEnabled: false, biometricAvailable: false, lockoutRemainingMs: 0, shielded: false });
  }

  async init(): Promise<void> {
    const meta = await this.vault.meta();
    this.set({
      status: meta ? 'locked' : 'needsOnboarding',
      passcodeKind: meta?.kind ?? 'numeric',
      biometricEnabled: !!meta?.biometric,
      biometricAvailable: await biometricAvailable(),
      lockoutRemainingMs: await this.vault.lockoutRemainingMs(),
    });
  }

  /** Wire to document visibility / window focus. Returns a cleanup function. */
  attach(doc: Document = document, win: Window = window): () => void {
    const onVisibility = () => (doc.visibilityState === 'hidden' ? this.didHide() : this.didShow());
    const onBlur = () => this.set({ shielded: true });
    const onFocus = () => { if (doc.visibilityState === 'visible') this.set({ shielded: false }); };
    doc.addEventListener('visibilitychange', onVisibility);
    win.addEventListener('blur', onBlur);
    win.addEventListener('focus', onFocus);
    const onPageHide = () => this.lock();
    win.addEventListener('pagehide', onPageHide);
    return () => {
      win.removeEventListener('pagehide', onPageHide);
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('focus', onFocus);
    };
  }

  /**
   * Call right before opening a system picker (photo/file chooser, camera). On phones these can hide the page;
   * the next hide within the grace window doesn't lock unless the page stays hidden longer than the window.
   */
  expectExternalUI(): void {
    this.graceUntil = this.now() + AppLock.PICKER_GRACE_MS;
  }

  didHide(): void {
    this.set({ shielded: true });
    if (this.state.status !== 'unlocked') return;
    this.hiddenAt = this.now();
    this.hiddenWithGrace = this.hiddenAt < this.graceUntil;
    this.graceUntil = 0;
    if (this.hooks.relockTimeoutSeconds() === 0 && !this.hiddenWithGrace) this.lock();
  }

  didShow(): void {
    this.set({ shielded: false });
    if (this.state.status === 'unlocked' && this.hiddenAt !== null) {
      const allowed = Math.max(this.hooks.relockTimeoutSeconds() * 1000, this.hiddenWithGrace ? AppLock.PICKER_GRACE_MS : 0);
      if (this.now() - this.hiddenAt >= allowed) this.lock();
    }
    this.hiddenAt = null;
    this.hiddenWithGrace = false;
  }

  async completeOnboarding(input: { displayName: string; passcode: string; kind: PasscodeKind; enableBiometric: boolean }): Promise<{ biometricError?: string }> {
    if (await this.vault.exists()) throw new Error('Homeroom is already set up.');
    const dek = await this.vault.create(input.passcode, input.kind);
    this.dek = dek;
    await this.hooks.opened(dek, { displayName: input.displayName.trim() });
    this.set({ status: 'unlocked', passcodeKind: input.kind, lockoutRemainingMs: 0 });
    if (input.enableBiometric) {
      try {
        await this.enableBiometric();
      } catch (e) {
        return { biometricError: e instanceof Error ? e.message : String(e) };
      }
    }
    return {};
  }

  async unlock(passcode: string): Promise<UnlockOutcome> {
    const r = await this.vault.unlock(passcode);
    if (r.status === 'success') {
      await this.open(r.dek);
      return { status: 'success' };
    }
    this.set({ lockoutRemainingMs: r.status === 'lockedOut' ? r.remainingMs : 0 });
    return r;
  }

  /** Face ID / Touch ID / Windows Hello. Returns false when cancelled or unavailable. */
  async unlockWithBiometric(): Promise<boolean> {
    const bio = (await this.vault.meta())?.biometric;
    if (!bio) return false;
    try {
      const out = await evaluate(fromBase64(bio.credentialId), fromBase64(bio.prfSalt));
      const dek = await this.vault.unlockWithBiometricSecret(out);
      if (!dek) return false;
      await this.open(dek);
      return true;
    } catch (e) {
      if (e instanceof BiometricError && e.code === 'cancelled') return false;
      throw e;
    }
  }

  private async open(dek: CryptoKey) {
    this.dek = dek;
    await this.hooks.opened(dek);
    this.hiddenAt = null;
    this.set({ status: 'unlocked', lockoutRemainingMs: 0 });
  }

  lock(): void {
    if (this.state.status !== 'unlocked') return;
    this.dek = null;
    this.hooks.closed();
    this.set({ status: 'locked' });
  }

  async refreshLockout(): Promise<void> {
    this.set({ lockoutRemainingMs: await this.vault.lockoutRemainingMs() });
  }

  async changePasscode(current: string, next: string, kind: PasscodeKind): Promise<void> {
    await this.vault.changePasscode(current, next, kind);
    this.set({ passcodeKind: kind });
  }

  async enableBiometric(): Promise<void> {
    if (!this.dek) throw new Error('Unlock Homeroom first.');
    const { credentialId, prfSalt, prfOutput } = await registerBiometric();
    await this.vault.enableBiometric(this.dek, prfOutput, credentialId, prfSalt);
    this.set({ biometricEnabled: true });
  }

  async disableBiometric(): Promise<void> {
    await this.vault.disableBiometric();
    this.set({ biometricEnabled: false });
  }

  /** After Reset: back to onboarding. */
  wiped(): void {
    this.dek = null;
    this.set({ status: 'needsOnboarding', biometricEnabled: false, lockoutRemainingMs: 0 });
  }
}
