// WebCrypto helpers: PBKDF2-SHA256 key derivation and AES-256-GCM sealing.
// The passcode never leaves this module except as a derived, non-extractable CryptoKey.

export const PBKDF2_ITERATIONS = 310_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Key-encryption key from a passcode (PBKDF2-SHA256). Used only to wrap/unwrap the data key. */
export async function deriveKEK(passcode: string, salt: Uint8Array<ArrayBuffer>, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passcode.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

/** Key-encryption key from 32 bytes of secret material (WebAuthn PRF output) via HKDF-SHA256. */
export async function deriveKEKFromSecret(secret: BufferSource, info: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  );
}

/** Random data-encryption key. Extractable only so it can be wrapped; it is never exported in the clear. */
export async function generateDEK(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export interface WrappedKey {
  iv: string;
  wrapped: string;
}

export async function wrapDEK(dek: CryptoKey, kek: CryptoKey): Promise<WrappedKey> {
  const iv = randomBytes(12);
  const wrapped = new Uint8Array(await crypto.subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv }));
  return { iv: toBase64(iv), wrapped: toBase64(wrapped) };
}

/** Throws if the KEK is wrong (AES-GCM authentication fails) — this is how a wrong passcode is detected. */
export async function unwrapDEK(w: WrappedKey, kek: CryptoKey): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    'raw', fromBase64(w.wrapped), kek, { name: 'AES-GCM', iv: fromBase64(w.iv) },
    { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
  );
}

export interface Sealed {
  iv: Uint8Array<ArrayBuffer>;
  ct: Uint8Array<ArrayBuffer>;
}

export async function sealBytes(dek: CryptoKey, data: Uint8Array<ArrayBuffer>, aad?: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const params: AesGcmParams = aad ? { name: 'AES-GCM', iv, additionalData: enc.encode(aad) } : { name: 'AES-GCM', iv };
  return { iv, ct: new Uint8Array(await crypto.subtle.encrypt(params, dek, data)) };
}

export async function openBytes(dek: CryptoKey, sealed: Sealed, aad?: string): Promise<Uint8Array<ArrayBuffer>> {
  const params: AesGcmParams = aad ? { name: 'AES-GCM', iv: sealed.iv, additionalData: enc.encode(aad) } : { name: 'AES-GCM', iv: sealed.iv };
  return new Uint8Array(await crypto.subtle.decrypt(params, dek, sealed.ct));
}

/** Encrypts any JSON value. `aad` binds the ciphertext to its record id so records can't be swapped. */
export async function sealJSON(dek: CryptoKey, value: unknown, aad?: string): Promise<Sealed> {
  return sealBytes(dek, enc.encode(JSON.stringify(value)), aad);
}

export async function openJSON<T>(dek: CryptoKey, sealed: Sealed, aad?: string): Promise<T> {
  return JSON.parse(dec.decode(await openBytes(dek, sealed, aad))) as T;
}
