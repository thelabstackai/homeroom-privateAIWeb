// The app lock. The passcode derives (PBKDF2-SHA256, 310k) a key that wraps a random data key (DEK); every record
// is encrypted with the DEK. There is no stored passcode hash: a wrong passcode fails AES-GCM authentication when
// unwrapping. Optional biometric unlock wraps the same DEK with a key from the WebAuthn PRF extension.
// Nothing here ever leaves the device.

import { deriveKEK, deriveKEKFromSecret, fromBase64, generateDEK, PBKDF2_ITERATIONS, randomBytes, toBase64, unwrapDEK, wrapDEK, type WrappedKey } from './crypto';
import type { Backend } from './db';
import { FREE_ATTEMPTS, registerFailure, remainingLockoutMs, type LockoutState, type PasscodeKind } from './security';

export interface BiometricWrap {
  credentialId: string; // base64
  prfSalt: string;      // base64
  wrapped: WrappedKey;
}

export interface VaultMeta {
  version: 1;
  kind: PasscodeKind;
  salt: string;
  iterations: number;
  wrapped: WrappedKey;
  biometric?: BiometricWrap;
}

export type UnlockResult =
  | { status: 'success'; dek: CryptoKey }
  | { status: 'wrong'; remainingFreeAttempts: number }
  | { status: 'lockedOut'; remainingMs: number };

const BIO_INFO = 'homeroom-biometric-kek-v1';

export class Vault {
  constructor(private backend: Backend, private iterations = PBKDF2_ITERATIONS, private now: () => number = Date.now) {}

  meta(): Promise<VaultMeta | undefined> { return this.backend.getMeta<VaultMeta>('vault'); }
  async exists(): Promise<boolean> { return (await this.meta()) !== undefined; }

  async lockout(): Promise<LockoutState> {
    return (await this.backend.getMeta<LockoutState>('lockout')) ?? { failedAttempts: 0, lockedUntil: null };
  }

  async lockoutRemainingMs(): Promise<number> { return remainingLockoutMs(await this.lockout(), this.now()); }

  /** Onboarding: creates the data key and protects it with the passcode. */
  async create(passcode: string, kind: PasscodeKind): Promise<CryptoKey> {
    const salt = randomBytes(16);
    const dek = await generateDEK();
    const wrapped = await wrapDEK(dek, await deriveKEK(passcode, salt, this.iterations));
    await this.backend.setMeta('vault', { version: 1, kind, salt: toBase64(salt), iterations: this.iterations, wrapped } satisfies VaultMeta);
    await this.backend.setMeta('lockout', { failedAttempts: 0, lockedUntil: null } satisfies LockoutState);
    return dek;
  }

  async unlock(passcode: string): Promise<UnlockResult> {
    const meta = await this.meta();
    if (!meta) return { status: 'wrong', remainingFreeAttempts: 0 };
    const lockout = await this.lockout();
    const remaining = remainingLockoutMs(lockout, this.now());
    if (remaining > 0) return { status: 'lockedOut', remainingMs: remaining };
    try {
      const dek = await unwrapDEK(meta.wrapped, await deriveKEK(passcode, fromBase64(meta.salt), meta.iterations));
      await this.backend.setMeta('lockout', { failedAttempts: 0, lockedUntil: null } satisfies LockoutState);
      return { status: 'success', dek };
    } catch {
      const next = registerFailure(lockout, this.now());
      await this.backend.setMeta('lockout', next);
      const wait = remainingLockoutMs(next, this.now());
      if (wait > 0) return { status: 'lockedOut', remainingMs: wait };
      return { status: 'wrong', remainingFreeAttempts: Math.max(0, FREE_ATTEMPTS - next.failedAttempts) };
    }
  }

  /** Re-wraps the data key; records don't need re-encrypting. Throws 'wrong-passcode' if `current` is wrong. */
  async changePasscode(current: string, next: string, kind: PasscodeKind): Promise<void> {
    const meta = await this.meta();
    if (!meta) throw new Error('No passcode is set.');
    // Same lockout rules as unlock(), so this can't be used to guess the passcode.
    const lockout = await this.lockout();
    if (remainingLockoutMs(lockout, this.now()) > 0) throw new Error('Too many wrong attempts. Try again later.');
    let dek: CryptoKey;
    try {
      dek = await unwrapDEK(meta.wrapped, await deriveKEK(current, fromBase64(meta.salt), meta.iterations));
    } catch {
      await this.backend.setMeta('lockout', registerFailure(lockout, this.now()));
      throw new Error('The current passcode is wrong.');
    }
    await this.backend.setMeta('lockout', { failedAttempts: 0, lockedUntil: null } satisfies LockoutState);
    const salt = randomBytes(16);
    const wrapped = await wrapDEK(dek, await deriveKEK(next, salt, this.iterations));
    await this.backend.setMeta('vault', { ...meta, kind, salt: toBase64(salt), iterations: this.iterations, wrapped } satisfies VaultMeta);
  }

  async enableBiometric(dek: CryptoKey, prfOutput: BufferSource, credentialId: Uint8Array, prfSalt: Uint8Array): Promise<void> {
    const meta = await this.meta();
    if (!meta) throw new Error('No passcode is set.');
    const wrapped = await wrapDEK(dek, await deriveKEKFromSecret(prfOutput, BIO_INFO));
    await this.backend.setMeta('vault', { ...meta, biometric: { credentialId: toBase64(credentialId), prfSalt: toBase64(prfSalt), wrapped } } satisfies VaultMeta);
  }

  async disableBiometric(): Promise<void> {
    const meta = await this.meta();
    if (!meta) return;
    const { biometric: _removed, ...rest } = meta;
    await this.backend.setMeta('vault', rest satisfies VaultMeta);
  }

  async unlockWithBiometricSecret(prfOutput: BufferSource): Promise<CryptoKey | null> {
    const bio = (await this.meta())?.biometric;
    if (!bio) return null;
    try {
      const dek = await unwrapDEK(bio.wrapped, await deriveKEKFromSecret(prfOutput, BIO_INFO));
      await this.backend.setMeta('lockout', { failedAttempts: 0, lockedUntil: null } satisfies LockoutState);
      return dek;
    } catch {
      return null;
    }
  }
}
