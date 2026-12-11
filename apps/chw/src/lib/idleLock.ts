/** Rules of the CHW app lock (Step 4.2), without native modules so they are unit-tested. */

/** The app locks after 5 minutes away (background) and at every cold start. */
export const IDLE_LOCK_MS = 5 * 60_000;

export function shouldLockOnReturn(backgroundedAt: number | null, now: number): boolean {
  return backgroundedAt !== null && now - backgroundedAt >= IDLE_LOCK_MS;
}

/** What the lock screen can offer, from expo-local-authentication's enrolled security level (0 = none). */
export function unlockMethod(securityLevel: number): 'device' | 'none' {
  return securityLevel > 0 ? 'device' : 'none';
}
