import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  disableLock,
  enableLock,
  isLockEnabled,
  mustSignInAgain,
  unlockWithBiometrics,
  usesBiometrics,
  verifyPin,
} from './appLock';

// The app lock with a fake secure store. Real key store failures need a phone.
const items = vi.hoisted(() => new Map<string, string>());
const broken = vi.hoisted(() => ({ delete: false }));

vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
const authenticate = vi.hoisted(() => vi.fn(() => Promise.resolve({ success: true })));
vi.mock('expo-local-authentication', () => ({ authenticateAsync: authenticate }));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: (key: string) => Promise.resolve(items.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    items.set(key, value);
    return Promise.resolve();
  },
  deleteItemAsync: (key: string) => {
    if (broken.delete) return Promise.reject(new Error('store'));
    items.delete(key);
    return Promise.resolve();
  },
}));

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
// Each PIN check is slow on purpose (PBKDF2), and more so when every package is tested at the same time.
vi.setConfig({ testTimeout: 30_000 });

const FLAG = `jorapha.applock.${A}.enabled`;
const yes = () => true;
const PIN = '739152';

beforeEach(() => {
  items.clear();
  broken.delete = false;
  authenticate.mockClear();
});

describe('app lock setting', () => {
  it('is off at first, then on, then off', async () => {
    expect(await isLockEnabled(A)).toBe(false);
    expect(await enableLock(A, PIN, false, yes)).toBe('enabled');
    expect(await isLockEnabled(A)).toBe(true);
    expect(await disableLock(A, yes)).toBe(true);
    expect(await isLockEnabled(A)).toBe(false);
  });

  it('is never "off" when only the flag is lost', async () => {
    await enableLock(A, PIN, false, yes);
    items.delete(FLAG);
    await expect(isLockEnabled(A)).rejects.toThrow();
    expect(await verifyPin(A, PIN)).toBe('too-many');
    // After a sign-out, the damaged setting can be cleared.
    expect(await disableLock(A, yes)).toBe(true);
    expect(await isLockEnabled(A)).toBe(false);
  });

  it('is off, not damaged, after a change that was interrupted', async () => {
    items.set(FLAG, '0');
    items.set(`jorapha.applock.${A}.secret`, '{}');
    expect(await isLockEnabled(A)).toBe(false);
  });

  it('is not turned on after a sign-out during the PIN calculation', async () => {
    let same = true;
    const enabling = enableLock(A, PIN, false, () => same);
    same = false;
    expect(await enabling).toBe('account-changed');
    expect(items.size).toBe(0);
  });

  it('never replaces a PIN, even after two quick taps', async () => {
    const results = await Promise.all([
      enableLock(A, PIN, false, yes),
      enableLock(A, '864209', false, yes),
    ]);
    expect([...results].sort()).toEqual(['already-on', 'enabled']);
  });

  it('keeps the lock when turning it off is no longer allowed', async () => {
    await enableLock(A, PIN, false, yes);
    expect(await disableLock(A, () => Promise.resolve(false))).toBe(false);
    await expect(disableLock(A, () => Promise.reject(new Error('store')))).rejects.toThrow();
    expect(await isLockEnabled(A)).toBe(true);
  });

  it('gives a new sign-in the result of a cleanup that started before it', async () => {
    await enableLock(A, PIN, false, yes);
    const cleanup = disableLock(A, yes);
    expect(await isLockEnabled(A)).toBe(false);
    expect(await cleanup).toBe(true);
  });
});

describe('PIN check', () => {
  it('counts wrong PINs and stops at the limit', async () => {
    await enableLock(A, PIN, false, yes);
    expect(await verifyPin(A, '000001')).toBe('wrong');
    expect(await verifyPin(A, PIN)).toBe('ok');
    for (let i = 0; i < 4; i++) expect(await verifyPin(A, '000001')).toBe('wrong');
    expect(await verifyPin(A, '000001')).toBe('too-many');
  });
});

describe('one lock per account', () => {
  const PIN_B = '864209';

  it("never opens one account with another person's PIN", async () => {
    await enableLock(A, PIN, false, yes);
    await enableLock(B, PIN_B, true, yes);
    expect(await verifyPin(B, PIN)).toBe('wrong');
    expect(await verifyPin(A, PIN_B)).toBe('wrong');
    expect(await verifyPin(B, PIN_B)).toBe('ok');
    expect([await usesBiometrics(A), await usesBiometrics(B)]).toEqual([false, true]);
  });

  it("does not ask a new person for the previous person's PIN", async () => {
    await enableLock(A, PIN, true, yes);
    expect(await isLockEnabled(B)).toBe(false);
    expect(await usesBiometrics(B)).toBe(false);
    // The first person's lock is still there when they come back.
    expect(await isLockEnabled(A)).toBe(true);
  });

  it('counts wrong PINs, turns off and breaks separately', async () => {
    await enableLock(A, PIN, false, yes);
    await enableLock(B, PIN_B, false, yes);
    for (let i = 0; i < 4; i++) expect(await verifyPin(A, '000001')).toBe('wrong');
    expect(await verifyPin(B, '000001')).toBe('wrong');
    expect(await verifyPin(A, '000001')).toBe('too-many');
    items.delete(FLAG);
    await expect(isLockEnabled(A)).rejects.toThrow();
    expect(await isLockEnabled(B)).toBe(true);
    expect(await disableLock(A, yes)).toBe(true);
    expect(await verifyPin(B, PIN_B)).toBe('ok');
  });

  it('refuses anything that is not an account id', async () => {
    for (const id of ['', 'undefined', `${A}.enabled`]) {
      await expect(isLockEnabled(id)).rejects.toThrow();
      await expect(verifyPin(id, PIN)).rejects.toThrow();
      await expect(enableLock(id, PIN, false, yes)).rejects.toThrow();
      await expect(disableLock(id, yes)).rejects.toThrow();
    }
    expect(items.size).toBe(0);
  });
});

describe('the limit of wrong PINs', () => {
  const FAILED = `jorapha.applock.${A}.failed`;

  async function reachLimit() {
    await enableLock(A, PIN, true, yes);
    for (let i = 0; i < 4; i++) expect(await verifyPin(A, '000001')).toBe('wrong');
    expect(await verifyPin(A, '000001')).toBe('too-many');
  }

  it('refuses the right PIN, also after the app was closed and opened again', async () => {
    await reachLimit();
    expect(await verifyPin(A, PIN)).toBe('too-many');
    vi.resetModules();
    const restarted = await import('./appLock');
    expect(await restarted.mustSignInAgain(A)).toBe(true);
    for (let i = 0; i < 3; i++) expect(await restarted.verifyPin(A, PIN)).toBe('too-many');
    expect(items.get(FAILED)).toBe('5');
  });

  it('refuses fingerprint and face without asking for them', async () => {
    await reachLimit();
    expect(await unlockWithBiometrics(A, 'TEST', yes)).toBe('too-many');
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('refuses them when the limit is reached while the prompt is open', async () => {
    await enableLock(A, PIN, true, yes);
    authenticate.mockImplementationOnce(() => {
      items.set(FAILED, '5');
      return Promise.resolve({ success: true });
    });
    expect(await unlockWithBiometrics(A, 'TEST', yes)).toBe('too-many');
  });

  it.each([null, '', '-1', 'NaN', '1e3', ' 2'])(
    'counts a damaged counter (%j) as reached',
    async (raw) => {
      await enableLock(A, PIN, true, yes);
      if (raw === null) items.delete(FAILED);
      else items.set(FAILED, raw);
      expect(await mustSignInAgain(A)).toBe(true);
      expect(await verifyPin(A, PIN)).toBe('too-many');
      expect(await unlockWithBiometrics(A, 'TEST', yes)).toBe('too-many');
    },
  );

  it('ends only when the lock is removed (after signing out)', async () => {
    await reachLimit();
    expect(await disableLock(A, yes)).toBe(true);
    expect(await enableLock(A, PIN, false, yes)).toBe('enabled');
    expect(await verifyPin(A, PIN)).toBe('ok');
  });
});

describe('fingerprint and face', () => {
  it('open the app below the limit, only when they are turned on', async () => {
    await enableLock(A, PIN, true, yes);
    await enableLock(B, '864209', false, yes);
    expect(await unlockWithBiometrics(A, 'TEST', yes)).toBe('ok');
    expect(await unlockWithBiometrics(B, 'TEST', yes)).toBe('cancelled');
    expect(authenticate).toHaveBeenCalledTimes(1);
  });

  it('are not asked for by a screen that has closed', async () => {
    await enableLock(A, PIN, true, yes);
    expect(await unlockWithBiometrics(A, 'TEST', () => false)).toBe('cancelled');
    expect(authenticate).not.toHaveBeenCalled();
  });
});

describe('turning the lock off', () => {
  it('leaves nothing behind, not even the account id', async () => {
    await enableLock(A, PIN, false, yes);
    await disableLock(A, yes);
    expect(items.size).toBe(0);
  });

  it('is off, and reported as off, when only the cleanup fails', async () => {
    await enableLock(A, PIN, false, yes);
    broken.delete = true;
    expect(await disableLock(A, yes)).toBe(true);
    expect(await isLockEnabled(A)).toBe(false);
    expect(await enableLock(A, '864209', false, yes)).toBe('enabled');
    expect(await verifyPin(A, '864209')).toBe('ok');
  });
});
