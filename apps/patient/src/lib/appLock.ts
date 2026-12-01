import { isAcceptablePin, MAX_PIN_ATTEMPTS } from '@jorapha/domain';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

/**
 * Optional app lock (Step 2.1): a PIN and/or the phone's biometrics. FAILS CLOSED (security review, 2026-11-27):
 * - each value is its own small SecureStore item (one atomic write each; no chunking, no delete-then-write);
 * - the "enabled" flag is separate from the PIN data: enabled but unreadable PIN data means the person must sign
 *   in again, never "unlocked";
 * - the flag is '1' (on), '0' (off, or being changed) or missing (never used). Android can answer "missing" for a
 *   damaged value: a missing flag with PIN data is an error, and the app stays locked;
 * - every read and change waits for the one before, so a late change never undoes a newer one;
 * - each account has its own lock: PIN, biometrics setting and wrong attempts. One person's lock never opens, blocks
 *   or changes another person's (owner decision, 2026-12-01);
 * - the wrong-attempt counter is raised BEFORE the PIN is compared, so killing the app mid-check still counts.
 * The PIN is stretched with PBKDF2-SHA256 (100 000 iterations, random salt): a 4-6 digit PIN is weak, and people
 * may reuse their Mobile Money or SIM PIN. Only the derived hash is stored; the PIN is never stored or logged.
 */
function keysOf(userId: string) {
  // Account ids are UUIDs. Anything else must never share or mix up a lock.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error('invalid account id');
  }
  const prefix = `jorapha.applock.${userId.toLowerCase()}`;
  return {
    enabled: `${prefix}.enabled`,
    secret: `${prefix}.secret`,
    failed: `${prefix}.failed`,
  };
}
const PBKDF2_ITERATIONS = 100_000;

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

interface LockSecret {
  salt: string;
  hash: string;
  iterations: number;
  biometrics: boolean;
}

async function readSecret(userId: string): Promise<LockSecret | null> {
  try {
    const raw = await SecureStore.getItemAsync(keysOf(userId).secret, options);
    const parsed = raw ? (JSON.parse(raw) as LockSecret) : null;
    return parsed && typeof parsed.hash === 'string' && typeof parsed.salt === 'string'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

async function derive(pin: string, salt: string, iterations: number): Promise<string> {
  const key = await pbkdf2Async(sha256, pin, salt, { c: iterations, dkLen: 32 });
  return bytesToHex(key);
}

function randomSalt(): string {
  return bytesToHex(Crypto.getRandomBytes(16));
}

let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

async function readEnabled(userId: string): Promise<boolean> {
  const keys = keysOf(userId);
  const flag = await SecureStore.getItemAsync(keys.enabled, options);
  if (flag === '1') return true;
  if (flag === '0') return false;
  if (flag === null && (await SecureStore.getItemAsync(keys.secret, options)) === null)
    return false;
  throw new Error('The app lock setting is damaged');
}

/** Throws when the setting cannot be read or is damaged: the caller must keep the app locked. */
export function isLockEnabled(userId: string): Promise<boolean> {
  return inOrder(() => readEnabled(userId));
}

export async function usesBiometrics(userId: string): Promise<boolean> {
  return (await readSecret(userId))?.biometrics ?? false;
}

/** Whether this phone can offer biometrics (hardware present and something enrolled). */
export async function biometricsAvailable(): Promise<boolean> {
  return (
    (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync())
  );
}

export type EnableResult = 'enabled' | 'already-on' | 'weak-pin' | 'account-changed';

/**
 * Turns the lock on with a new PIN. Never replaces a PIN that is already set. sameAccount is asked after the slow
 * PIN calculation, just before anything is saved: a sign-out meanwhile cancels it.
 */
export async function enableLock(
  userId: string,
  pin: string,
  biometrics: boolean,
  sameAccount: () => boolean,
): Promise<EnableResult> {
  if (!isAcceptablePin(pin)) return 'weak-pin';
  const salt = randomSalt();
  const secret: LockSecret = {
    salt,
    hash: await derive(pin, salt, PBKDF2_ITERATIONS),
    iterations: PBKDF2_ITERATIONS,
    biometrics,
  };
  return inOrder(async () => {
    const keys = keysOf(userId);
    if (await readEnabled(userId)) return 'already-on';
    if (!sameAccount()) return 'account-changed';
    // "Off" first and "on" last: a half-done change never locks without a PIN, and never looks damaged.
    await SecureStore.setItemAsync(keys.enabled, '0', options);
    await SecureStore.setItemAsync(keys.secret, JSON.stringify(secret), options);
    await SecureStore.setItemAsync(keys.failed, '0', options);
    await SecureStore.setItemAsync(keys.enabled, '1', options);
    return 'enabled';
  });
}

/** Turns the lock off if it is still allowed when its turn comes. Returns whether it did. */
export function disableLock(
  userId: string,
  allowed: () => boolean | Promise<boolean>,
): Promise<boolean> {
  return inOrder(async () => {
    const keys = keysOf(userId);
    if (!(await allowed())) return false;
    // "Off" first: the lock is off whatever happens to the rest.
    await SecureStore.setItemAsync(keys.enabled, '0', options);
    await SecureStore.deleteItemAsync(keys.secret, options);
    await SecureStore.deleteItemAsync(keys.failed, options);
    return true;
  });
}

export type PinResult = 'ok' | 'wrong' | 'too-many';

/**
 * Checks a PIN. 'too-many' (MAX_PIN_ATTEMPTS reached, or the lock is on but its data is unreadable) means the
 * caller must sign the person out.
 */
export function verifyPin(userId: string, pin: string): Promise<PinResult> {
  return inOrder(() => checkPin(userId, pin));
}

async function checkPin(userId: string, pin: string): Promise<PinResult> {
  const keys = keysOf(userId);
  // The lock screen is showing, so anything but "on" is an error, never a correct PIN.
  if ((await SecureStore.getItemAsync(keys.enabled, options)) !== '1') return 'too-many';
  const secret = await readSecret(userId);
  if (!secret) return 'too-many'; // fail closed
  const failedBefore = Number((await SecureStore.getItemAsync(keys.failed, options)) ?? '0');
  const failed = Number.isFinite(failedBefore) ? failedBefore + 1 : MAX_PIN_ATTEMPTS;
  // Count the attempt before checking it: killing the app now still counts it.
  await SecureStore.setItemAsync(keys.failed, String(failed), options);
  if ((await derive(pin, secret.salt, secret.iterations)) === secret.hash) {
    await SecureStore.setItemAsync(keys.failed, '0', options);
    return 'ok';
  }
  return failed >= MAX_PIN_ATTEMPTS ? 'too-many' : 'wrong';
}

/** Biometric unlock (strong biometrics only) through the system prompt; false if cancelled or unavailable. */
export async function unlockWithBiometrics(promptMessage: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    disableDeviceFallback: true,
    biometricsSecurityLevel: 'strong',
  });
  return result.success;
}
