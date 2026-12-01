import { beforeEach, describe, expect, it, vi } from 'vitest';

import { disableLock, enableLock, isLockEnabled, verifyPin } from './appLock';

// The app lock with a fake secure store. Real key store failures need a phone.
const items = vi.hoisted(() => new Map<string, string>());

vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
vi.mock('expo-local-authentication', () => ({}));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: (key: string) => Promise.resolve(items.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    items.set(key, value);
    return Promise.resolve();
  },
  deleteItemAsync: (key: string) => {
    items.delete(key);
    return Promise.resolve();
  },
}));

const FLAG = 'jorapha.applock.enabled';
const yes = () => true;
const PIN = '739152';

beforeEach(() => items.clear());

describe('app lock setting', () => {
  it('is off at first, then on, then off', async () => {
    expect(await isLockEnabled()).toBe(false);
    expect(await enableLock(PIN, false, yes)).toBe('enabled');
    expect(await isLockEnabled()).toBe(true);
    expect(await disableLock(yes)).toBe(true);
    expect(await isLockEnabled()).toBe(false);
  });

  it('is never "off" when only the flag is lost', async () => {
    await enableLock(PIN, false, yes);
    items.delete(FLAG);
    await expect(isLockEnabled()).rejects.toThrow();
    expect(await verifyPin(PIN)).toBe('too-many');
    // After a sign-out, the damaged setting can be cleared.
    expect(await disableLock(yes)).toBe(true);
    expect(await isLockEnabled()).toBe(false);
  });

  it('is off, not damaged, after a change that was interrupted', async () => {
    items.set(FLAG, '0');
    items.set('jorapha.applock.secret', '{}');
    expect(await isLockEnabled()).toBe(false);
  });

  it('is not turned on after a sign-out during the PIN calculation', async () => {
    let same = true;
    const enabling = enableLock(PIN, false, () => same);
    same = false;
    expect(await enabling).toBe('account-changed');
    expect(items.size).toBe(0);
  });

  it('never replaces a PIN, even after two quick taps', async () => {
    const results = await Promise.all([
      enableLock(PIN, false, yes),
      enableLock('864209', false, yes),
    ]);
    expect([...results].sort()).toEqual(['already-on', 'enabled']);
  });

  it('keeps the lock when turning it off is no longer allowed', async () => {
    await enableLock(PIN, false, yes);
    expect(await disableLock(() => Promise.resolve(false))).toBe(false);
    await expect(disableLock(() => Promise.reject(new Error('store')))).rejects.toThrow();
    expect(await isLockEnabled()).toBe(true);
  });

  it('gives a new sign-in the result of a cleanup that started before it', async () => {
    await enableLock(PIN, false, yes);
    const cleanup = disableLock(yes);
    expect(await isLockEnabled()).toBe(false);
    expect(await cleanup).toBe(true);
  });
});

describe('PIN check', () => {
  it('counts wrong PINs and stops at the limit', async () => {
    await enableLock(PIN, false, yes);
    expect(await verifyPin('000001')).toBe('wrong');
    expect(await verifyPin(PIN)).toBe('ok');
    for (let i = 0; i < 4; i++) expect(await verifyPin('000001')).toBe('wrong');
    expect(await verifyPin('000001')).toBe('too-many');
  });
});
