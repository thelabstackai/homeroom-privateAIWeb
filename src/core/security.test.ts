import { describe, expect, it } from 'vitest';
import { FREE_ATTEMPTS, registerFailure, remainingLockoutMs, validatePasscode, type LockoutState } from './security';
import { deriveKEK, generateDEK, openJSON, randomBytes, sealJSON, unwrapDEK, wrapDEK } from './crypto';

describe('passcode policy', () => {
  it('validates', () => {
    expect(validatePasscode('48291', '48291', 'numeric')).toMatch(/at least 6/);
    expect(validatePasscode('111111', '111111', 'numeric')).toMatch(/simple/);
    expect(validatePasscode('123456', '123456', 'numeric')).toMatch(/simple/);
    expect(validatePasscode('482916', '482917', 'numeric')).toMatch(/match/);
    expect(validatePasscode('482916', '482916', 'numeric')).toBeNull();
    expect(validatePasscode('password', 'password', 'alphanumeric')).toMatch(/number or symbol/);
    expect(validatePasscode('horse-battery', 'horse-battery', 'alphanumeric')).toBeNull();
  });
});

describe('lockout', () => {
  it('starts after 5 free attempts and doubles', () => {
    let s: LockoutState = { failedAttempts: 0, lockedUntil: null };
    for (let i = 0; i < FREE_ATTEMPTS; i++) s = registerFailure(s, 0);
    expect(remainingLockoutMs(s, 0)).toBe(0);
    s = registerFailure(s, 1000);
    expect(remainingLockoutMs(s, 1000)).toBe(30_000);
    s = registerFailure(s, 1000);
    expect(remainingLockoutMs(s, 1000)).toBe(60_000);
    for (let i = 0; i < 20; i++) s = registerFailure(s, 0);
    expect(remainingLockoutMs(s, 0)).toBe(3_600_000);
  });
});

describe('key wrapping', () => {
  it('unwraps only with the right passcode and seals JSON with AAD', async () => {
    const salt = randomBytes(16);
    const dek = await generateDEK();
    const wrapped = await wrapDEK(dek, await deriveKEK('482916', salt, 1000));
    const again = await unwrapDEK(wrapped, await deriveKEK('482916', salt, 1000));
    await expect(unwrapDEK(wrapped, await deriveKEK('000000', salt, 1000))).rejects.toBeTruthy();
    const sealed = await sealJSON(dek, { hello: 'world' }, 'id-1');
    expect(await openJSON(again, sealed, 'id-1')).toEqual({ hello: 'world' });
    await expect(openJSON(again, sealed, 'id-2')).rejects.toBeTruthy();
  });
});
