import { describe, expect, it } from 'vitest';
import { EncryptedStore, MemoryBackend } from './db';
import { Vault } from './vault';

describe('Vault', () => {
  it('onboards, unlocks, locks out, persists and changes passcode', async () => {
    let now = 1_000_000;
    const backend = new MemoryBackend();
    const vault = new Vault(backend, 1000, () => now);
    expect(await vault.exists()).toBe(false);
    const dek = await vault.create('482916', 'numeric');
    const store = new EncryptedStore(backend, dek);
    await store.put('note', { id: 'n1', text: 'secret' });

    const ok = await vault.unlock('482916');
    expect(ok.status).toBe('success');
    if (ok.status === 'success') expect(await new EncryptedStore(backend, ok.dek).get('note', 'n1')).toEqual({ id: 'n1', text: 'secret' });

    expect(await vault.unlock('000000')).toEqual({ status: 'wrong', remainingFreeAttempts: 4 });
    for (let i = 0; i < 4; i++) await vault.unlock('000000');
    const sixth = await vault.unlock('000000');
    expect(sixth).toEqual({ status: 'lockedOut', remainingMs: 30_000 });
    // right passcode refused during lockout, and a "relaunch" (new Vault) keeps it
    expect((await new Vault(backend, 1000, () => now).unlock('482916')).status).toBe('lockedOut');
    now += 30_001;
    expect((await vault.unlock('482916')).status).toBe('success');
    expect((await vault.unlock('000000'))).toEqual({ status: 'wrong', remainingFreeAttempts: 4 });

    await expect(vault.changePasscode('999999', 'horse-battery', 'alphanumeric')).rejects.toThrow(/wrong/);
    await vault.changePasscode('482916', 'horse-battery', 'alphanumeric');
    expect((await vault.unlock('482916')).status).toBe('wrong');
    const changed = await vault.unlock('horse-battery');
    expect(changed.status).toBe('success');
    if (changed.status === 'success') expect(await new EncryptedStore(backend, changed.dek).get('note', 'n1')).toBeTruthy();
    expect((await vault.meta())?.kind).toBe('alphanumeric');
  });

  it('biometric secret unwraps the same data key', async () => {
    const backend = new MemoryBackend();
    const vault = new Vault(backend, 1000);
    const dek = await vault.create('482916', 'numeric');
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await vault.enableBiometric(dek, prf, new Uint8Array([1, 2]), new Uint8Array(32));
    expect(await vault.unlockWithBiometricSecret(crypto.getRandomValues(new Uint8Array(32)))).toBeNull();
    const bioDek = await vault.unlockWithBiometricSecret(prf);
    expect(bioDek).not.toBeNull();
    await new EncryptedStore(backend, dek).put('x', { id: 'a' });
    expect(await new EncryptedStore(backend, bioDek!).get('x', 'a')).toEqual({ id: 'a' });
    await vault.disableBiometric();
    expect(await vault.unlockWithBiometricSecret(prf)).toBeNull();
  });
});

describe('vault change passcode lockout', () => {
  it('wrong current passcodes count toward the lockout', async () => {
    const { MemoryBackend } = await import('./db');
    const { Vault } = await import('./vault');
    let t = 1_000_000;
    const v = new Vault(new MemoryBackend(), 1000, () => t);
    await v.create('482916', 'numeric');
    for (let i = 0; i < 6; i++) await expect(v.changePasscode('000000', '135792', 'numeric')).rejects.toThrow();
    expect(await v.lockoutRemainingMs()).toBeGreaterThan(0);
    await expect(v.changePasscode('482916', '135792', 'numeric')).rejects.toThrow(/Too many/);
    t += 60 * 60 * 1000 + 1;
    await v.changePasscode('482916', '135792', 'numeric');
    expect((await v.unlock('135792')).status).toBe('success');
  });
});
