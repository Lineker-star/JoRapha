import * as Crypto from 'expo-crypto';

import { secureStorage } from './secureStorage';

const KEY_DB = 'jorapha.db.key';
const KEY_DB_CREATED = 'jorapha.db.created';
const KEY_DEVICE = 'jorapha.device.id';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class DatabaseKeyLostError extends Error {}

/**
 * SQLCipher key: 256 random bits generated on first launch, kept only in the Android Keystore-backed secure
 * store, never sent anywhere. If the key is missing although a database was already created, we FAIL instead of
 * generating a new one: a new key would silently make the existing database (and its pending queue) unreadable.
 */
export async function getDatabaseKey(): Promise<string> {
  const existing = await secureStorage.getItem(KEY_DB);
  if (existing) return existing;
  if ((await secureStorage.getItem(KEY_DB_CREATED)) !== null) {
    throw new DatabaseKeyLostError('database key missing for an existing database');
  }
  const key = toHex(await Crypto.getRandomBytesAsync(32));
  await secureStorage.setItem(KEY_DB, key);
  return key;
}

export async function markDatabaseCreated(): Promise<void> {
  await secureStorage.setItem(KEY_DB_CREATED, '1');
}

const deviceKey = (userId: string) => `${KEY_DEVICE}.${userId}`;

/**
 * Device id of this phone for one CHW (unit of revocation, identity.device_registration). The server binds an id
 * to one account, so each account keeps its own: a CHW who takes a shared phone back reuses their registration
 * instead of adding one per hand-over (the server allows 10 active devices per account).
 * Installs from before per-account ids kept one id for the phone (KEY_DEVICE): its recorded owner adopts it;
 * ensureOwner drops it before anyone else becomes the owner.
 */
export async function getDeviceId(userId: string): Promise<string> {
  const existing = await secureStorage.getItem(deviceKey(userId));
  if (existing) return existing;
  const legacy = await secureStorage.getItem(KEY_DEVICE);
  const id = legacy && (await getDatabaseOwner()) === userId ? legacy : Crypto.randomUUID();
  await secureStorage.setItem(deviceKey(userId), id);
  if (legacy) await secureStorage.removeItem(KEY_DEVICE);
  return id;
}

/** Drops a CHW's device id after a revocation: the server keeps that id revoked, so the next sign-in needs a new one. */
export async function forgetDeviceId(userId: string): Promise<void> {
  const id = await secureStorage.getItem(deviceKey(userId));
  // The id first: an id left without its secret could never learn of a revocation again; a stray secret is harmless.
  await secureStorage.removeItem(deviceKey(userId));
  if (id) await secureStorage.removeItem(checkKey(id));
}

/** This CHW's device id on this phone, without creating one. */
export function peekDeviceId(userId: string): Promise<string | null> {
  return secureStorage.getItem(deviceKey(userId));
}

const checkKey = (deviceId: string) => `jorapha.device.check.${deviceId}`;

/**
 * Random secret of this device id, created once and kept only here; the server stores its SHA-256 (0058). With it,
 * a phone whose session has ended can still learn that it was revoked, and erase its data.
 */
export async function getCheckSecret(deviceId: string): Promise<string> {
  const existing = await secureStorage.getItem(checkKey(deviceId));
  if (existing) return existing;
  const secret = toHex(await Crypto.getRandomBytesAsync(32));
  await secureStorage.setItem(checkKey(deviceId), secret);
  return secret;
}

export function peekCheckSecret(deviceId: string): Promise<string | null> {
  return secureStorage.getItem(checkKey(deviceId));
}

/** Lowercase hex SHA-256, as the server compares it. */
export function checkHashOf(secret: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, secret);
}

/** Drops the phone-wide id of older installs; it belongs to the previous owner's account. */
export async function forgetLegacyDeviceId(): Promise<void> {
  await secureStorage.removeItem(KEY_DEVICE);
}

const KEY_DB_OWNER = 'jorapha.db.owner';

/** The CHW (auth user id) the local database belongs to; null before the first sign-in recorded it. */
export async function getDatabaseOwner(): Promise<string | null> {
  return secureStorage.getItem(KEY_DB_OWNER);
}

export async function setDatabaseOwner(userId: string): Promise<void> {
  await secureStorage.setItem(KEY_DB_OWNER, userId);
}
