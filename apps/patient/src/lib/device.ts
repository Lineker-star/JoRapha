import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { secureStorage } from './secureStorage';
import { supabase } from './supabase';

const KEY_DEVICE = 'jorapha.device.id';

/**
 * Stable id of this install for one account (unit of revocation, identity.device_registration). Not shared between
 * accounts: the server refuses an id that belongs to somebody else, as on a phone used by two people.
 */
export async function getDeviceId(userId: string): Promise<string> {
  const key = `${KEY_DEVICE}.${userId}`;
  const existing = await secureStorage.getItem(key);
  if (existing) return existing;
  const id = Crypto.randomUUID();
  await secureStorage.setItem(key, id);
  return id;
}

/** Registers this install for the signed-in user at first sign-in (api.register_device). Best effort. */
export async function registerDevice(userId: string): Promise<void> {
  const deviceId = await getDeviceId(userId);
  const { error } = await supabase.schema('api').rpc('register_device', {
    p_device_id: deviceId,
    p_app: 'patient',
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    p_app_version: Constants.expoConfig?.version ?? null,
  });
  if (error) throw error;
  // The hash of this install's secret, so it can learn of a revocation after its session has ended. Best effort.
  await sendDeviceCheck(deviceId).catch(() => undefined);
}

const checkKey = (deviceId: string) => `jorapha.device.check.${deviceId}`;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Random secret of this install's device id, created once and kept only here; the server stores its SHA-256 (0058).
 * With it, an install whose session has ended can still learn that it was revoked.
 */
async function getCheckSecret(deviceId: string): Promise<string> {
  const existing = await secureStorage.getItem(checkKey(deviceId));
  if (existing) return existing;
  const secret = toHex(await Crypto.getRandomBytesAsync(32));
  await secureStorage.setItem(checkKey(deviceId), secret);
  return secret;
}

/** Sends the hash of this install's secret (api.set_device_check). The same hash again is a harmless retry. */
export async function sendDeviceCheck(deviceId: string): Promise<void> {
  const secret = await getCheckSecret(deviceId);
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, secret);
  const { error } = await supabase
    .schema('api')
    .rpc('set_device_check', { p_device_id: deviceId, p_check_hash: hash });
  if (error) throw error;
}

/** After a confirmed revocation: the server keeps that id revoked, so this account's next sign-in needs a new one. */
export async function forgetDeviceId(userId: string): Promise<void> {
  const key = `${KEY_DEVICE}.${userId}`;
  const id = await secureStorage.getItem(key);
  await secureStorage.removeItem(key);
  if (id) await secureStorage.removeItem(checkKey(id));
}

export type DeviceStatus = 'revoked' | 'active' | 'unknown';

/**
 * Whether this account's install was revoked, asked without a session (api.device_status). Offline, no secret yet or
 * an older server: "unknown". Only a clear "revoked" erases anything.
 */
export async function askDeviceStatus(userId: string): Promise<DeviceStatus> {
  try {
    const deviceId = await secureStorage.getItem(`${KEY_DEVICE}.${userId}`);
    if (!deviceId) return 'unknown';
    const secret = await secureStorage.getItem(checkKey(deviceId));
    if (!secret) return 'unknown';
    const { data, error } = await supabase
      // POST (the default for rpc): the secret stays in the body. Never { get: true }, which puts it in the URL and logs.
      .schema('api')
      .rpc('device_status', { p_device_id: deviceId, p_check_secret: secret });
    if (error) return 'unknown';
    return data === 'revoked' || data === 'active' ? data : 'unknown';
  } catch {
    return 'unknown';
  }
}
