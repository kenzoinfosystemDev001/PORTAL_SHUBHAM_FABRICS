/**
 * Pure rules for the Wipe All Data protection password (no database, no network).
 * Used by the server (lib/wipe-protection-server.ts) and by the Admin Console forms.
 */

/** The phrase the Super Admin types before the final Wipe All Data button enables. */
export const WIPE_CONFIRM_PHRASE = 'WIPE ALL DATA';

export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt only uses the first 72 bytes of a password, so longer passwords are refused rather than truncated. */
export const PASSWORD_MAX_BYTES = 72;

/** Failed password attempts allowed before the lock, and how long the lock lasts. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

/** Returns the list of problems with a new password; an empty list means it is acceptable. */
export function passwordProblems(password) {
  const problems = [];
  const value = typeof password === 'string' ? password : '';
  if (value.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (new TextEncoder().encode(value).length > PASSWORD_MAX_BYTES) problems.push(`Use at most ${PASSWORD_MAX_BYTES} bytes.`);
  if (!/[A-Z]/.test(value)) problems.push('Include an uppercase letter.');
  if (!/[a-z]/.test(value)) problems.push('Include a lowercase letter.');
  if (!/[0-9]/.test(value)) problems.push('Include a number.');
  if (!/[^A-Za-z0-9]/.test(value)) problems.push('Include a special character.');
  if (/\s/.test(value)) problems.push('Spaces are not allowed.');
  return problems;
}

/** Whole minutes left on a lock, rounded up; 0 when there is no active lock. */
export function lockMinutesLeft(lockedUntil, now = new Date()) {
  if (!lockedUntil) return 0;
  const ms = new Date(lockedUntil).getTime() - now.getTime();
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}
