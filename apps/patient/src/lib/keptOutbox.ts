import { askDeviceStatus, forgetDeviceId } from './device';
import { eraseOutbox } from './outboxStore';
import { secureStorage } from './secureStorage';

/**
 * Booking requests kept on the phone (outbox) after a sign-out the person did not ask for: the server ended the
 * session, for example because they revoked another of their devices (0058). They were told such requests are kept and
 * sent again by themselves, so they are not erased then: the same person signing in again continues them. They are
 * erased when this install turns out to be revoked itself (a stolen phone), or when another account signs in here.
 * A sign-out the person chose still erases them at once (after the warning, #114).
 */
const KEPT_FOR = 'jorapha.outbox.keptFor';

/** The server ended the session: keep this account's requests, unless this install was revoked. */
export async function keepAfterServerSignOut(userId: string): Promise<void> {
  await secureStorage.setItem(KEPT_FOR, userId);
  await eraseIfRevoked();
}

/** At start, signed out: requests still kept for somebody go if this install was revoked meanwhile. */
export async function eraseIfRevoked(): Promise<void> {
  const kept = await secureStorage.getItem(KEPT_FOR);
  if (!kept || (await askDeviceStatus(kept)) !== 'revoked') return;
  await eraseOutbox(kept);
  // The revoked id stays refused by the server: the next sign-in of this account registers a new one.
  await forgetDeviceId(kept);
  await secureStorage.removeItem(KEPT_FOR);
}

/** Somebody signed in: the same person continues their requests; another account means they are erased. */
export async function settleOnSignIn(userId: string): Promise<void> {
  const kept = await secureStorage.getItem(KEPT_FOR);
  if (!kept) return;
  if (kept !== userId) await eraseOutbox(kept);
  await secureStorage.removeItem(KEPT_FOR);
}
