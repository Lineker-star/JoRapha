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
  const { error } = await supabase.schema('api').rpc('register_device', {
    p_device_id: await getDeviceId(userId),
    p_app: 'patient',
    p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    p_app_version: Constants.expoConfig?.version ?? null,
  });
  if (error) throw error;
}
