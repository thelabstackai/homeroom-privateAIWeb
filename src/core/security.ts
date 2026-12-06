// Passcode policy + exponential lockout — same rules as the iPhone app.

export type PasscodeKind = 'numeric' | 'alphanumeric';
export const MIN_NUMERIC = 6;
export const MIN_ALPHANUMERIC = 8;

/** Returns an error message, or null when the passcode is acceptable. */
export function validatePasscode(secret: string, confirmation: string, kind: PasscodeKind): string | null {
  if (kind === 'numeric') {
    if (!/^\d*$/.test(secret)) return 'Passcode must contain only digits.';
    if (secret.length < MIN_NUMERIC) return `Passcode must be at least ${MIN_NUMERIC} digits.`;
    if (/^(\d)\1+$/.test(secret)) return 'Passcode is too simple. Avoid repeating one digit.';
    if ('0123456789012345678909876543210'.includes(secret)) return 'Passcode is too simple. Avoid sequences like 123456.';
  } else {
    if (secret.length < MIN_ALPHANUMERIC) return `Password must be at least ${MIN_ALPHANUMERIC} characters.`;
    if (!/[A-Za-z]/.test(secret) || !/[^A-Za-z]/.test(secret)) return 'Password needs letters and at least one number or symbol.';
  }
  if (secret !== confirmation) return 'Passcodes do not match.';
  return null;
}

export interface LockoutState {
  failedAttempts: number;
  /** epoch ms */
  lockedUntil: number | null;
}

export const FREE_ATTEMPTS = 5;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 3_600_000;

export function lockoutDelayMs(failures: number): number {
  if (failures <= FREE_ATTEMPTS) return 0;
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.min(failures - FREE_ATTEMPTS - 1, 20));
}

export function registerFailure(s: LockoutState, now: number): LockoutState {
  const failedAttempts = s.failedAttempts + 1;
  const delay = lockoutDelayMs(failedAttempts);
  return { failedAttempts, lockedUntil: delay > 0 ? now + delay : null };
}

export function remainingLockoutMs(s: LockoutState, now: number): number {
  return s.lockedUntil === null ? 0 : Math.max(0, s.lockedUntil - now);
}
