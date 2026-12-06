// Biometric unlock (Face ID, Touch ID, Windows Hello, Android) through a WebAuthn platform passkey with the PRF extension.
// The passkey never leaves the device's authenticator, and no server is involved: the challenge is random and
// unused, because the app only needs the PRF output, which wraps the data key in the vault.

import { randomBytes } from './crypto';

const RP_NAME = 'Homeroom Private AI';

/** True when the browser has a platform authenticator. PRF support is only known after create(). */
export async function biometricAvailable(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !window.PublicKeyCredential || !window.isSecureContext) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export class BiometricError extends Error {
  constructor(public readonly code: 'unsupported' | 'cancelled' | 'failed', message: string) {
    super(message);
    this.name = 'BiometricError';
  }
}

function mapError(e: unknown): BiometricError {
  if (e instanceof BiometricError) return e;
  if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
    return new BiometricError('cancelled', 'Biometric check was cancelled.');
  }
  return new BiometricError('failed', e instanceof Error ? e.message : String(e));
}

type PRFResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

/**
 * Creates the passkey and returns its id, the PRF salt, and the PRF output for that salt.
 * Throws BiometricError('unsupported') when the authenticator has no PRF support.
 */
export async function registerBiometric(): Promise<{ credentialId: Uint8Array<ArrayBuffer>; prfSalt: Uint8Array<ArrayBuffer>; prfOutput: ArrayBuffer }> {
  const prfSalt = randomBytes(32);
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: RP_NAME, id: location.hostname },
        // A random, local-only user handle: no name, email or profile data.
        user: { id: randomBytes(16), name: 'Homeroom', displayName: 'Homeroom' },
        challenge: randomBytes(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'required' },
        attestation: 'none',
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw mapError(e);
  }
  if (!cred) throw new BiometricError('cancelled', 'Biometric setup was cancelled.');
  const credentialId = new Uint8Array(cred.rawId);
  const ext = cred.getClientExtensionResults() as PRFResults;
  if (!ext.prf?.enabled && !ext.prf?.results?.first) {
    throw new BiometricError('unsupported', 'This browser or device can’t use biometrics to protect app data. Use your passcode instead.');
  }
  // Some authenticators only return PRF output on get(), not create().
  const prfOutput = ext.prf.results?.first ?? (await evaluate(credentialId, prfSalt));
  return { credentialId, prfSalt, prfOutput };
}

/** Asks for Face ID / fingerprint and returns the PRF output used to unwrap the data key. */
export async function evaluate(credentialId: Uint8Array<ArrayBuffer>, prfSalt: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  let assertion: PublicKeyCredential | null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        rpId: location.hostname,
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: credentialId }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw mapError(e);
  }
  if (!assertion) throw new BiometricError('cancelled', 'Biometric check was cancelled.');
  const out = (assertion.getClientExtensionResults() as PRFResults).prf?.results?.first;
  if (!out) throw new BiometricError('unsupported', 'This device didn’t return a biometric key. Use your passcode.');
  return out;
}
