import { checkHashOf, getCheckSecret, peekCheckSecret, peekDeviceId } from './deviceIdentity';
import { supabase } from './supabase';

export type DeviceStatus = 'revoked' | 'active' | 'unknown';

/** Sends the hash of this device's secret (api.set_device_check, 0058). The same hash again is a harmless retry. */
export async function sendDeviceCheck(deviceId: string): Promise<void> {
  const hash = await checkHashOf(await getCheckSecret(deviceId));
  const { error } = await supabase
    .schema('api')
    .rpc('set_device_check', { p_device_id: deviceId, p_check_hash: hash });
  if (error) throw error;
}

/**
 * Whether this CHW's device on this phone was revoked, asked without a session (api.device_status). Anything unclear
 * (offline, no secret yet, an older server) is "unknown": only a clear "revoked" erases anything.
 */
export async function askDeviceStatus(userId: string): Promise<DeviceStatus> {
  try {
    const deviceId = await peekDeviceId(userId);
    if (!deviceId) return 'unknown';
    const secret = await peekCheckSecret(deviceId);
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
