import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  endPushBeforeSignOut,
  keepPushFor,
  pushState,
  refreshPush,
  turnOffPush,
  turnOnPush,
} from './push';

const { stored, unregister, autoRegister, registerDevice, rpc } = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  unregister: vi.fn<() => Promise<void>>(),
  autoRegister: vi.fn<(on: boolean) => Promise<void>>(),
  registerDevice: vi.fn<(userId: string) => Promise<void>>(),
  rpc: vi.fn<(name: string, args: unknown) => Promise<{ error: Error | null }>>(),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: { eas: { projectId: 'project' } } } },
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  AndroidNotificationVisibility: { PRIVATE: 2 },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: () => Promise.resolve(null),
  getPermissionsAsync: () => Promise.resolve({ granted: true, canAskAgain: true }),
  getExpoPushTokenAsync: () => Promise.resolve({ data: 'ExponentPushToken[synthetic]' }),
  unregisterForNotificationsAsync: unregister,
  setAutoServerRegistrationEnabledAsync: autoRegister,
  dismissAllNotificationsAsync: () => Promise.resolve(),
}));
vi.mock('./device', () => ({
  getDeviceId: () => Promise.resolve('device'),
  registerDevice,
}));
vi.mock('./supabase', () => ({ supabase: { schema: () => ({ rpc }) } }));
vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(stored.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void stored.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void stored.delete(k)),
  },
}));

const same = () => true;

beforeEach(() => {
  stored.clear();
  unregister.mockReset().mockResolvedValue(undefined);
  autoRegister.mockReset().mockResolvedValue(undefined);
  registerDevice.mockReset().mockResolvedValue(undefined);
  rpc.mockReset().mockResolvedValue({ error: null });
});

describe('push on this phone', () => {
  it('is on only for the person who turned it on', async () => {
    expect(await turnOnPush('ama', same)).toBe('on');
    expect(await pushState('ama')).toBe('on');
    expect(await pushState('bih')).toBe('off');
    rpc.mockClear();
    await refreshPush('bih', same);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('is not on when the server refused or the account changed', async () => {
    rpc.mockResolvedValueOnce({ error: new Error('NOT_ALLOWED') });
    await expect(turnOnPush('ama', same)).rejects.toThrow();
    expect(await turnOnPush('ama', () => false)).toBe('off');
    expect(await pushState('ama')).toBe('off');
  });

  it('cancels later when the answer to a registration was lost', async () => {
    rpc.mockRejectedValueOnce(new Error('timeout'));
    await expect(turnOnPush('ama', same)).rejects.toThrow('timeout');
    await keepPushFor('ama');
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('keeps an earlier registration when only its refresh failed', async () => {
    await turnOnPush('ama', same);
    rpc.mockRejectedValueOnce(new Error('timeout'));
    await expect(refreshPush('ama', same)).rejects.toThrow('timeout');
    await keepPushFor('ama');
    expect(unregister).not.toHaveBeenCalled();
    expect(await pushState('ama')).toBe('on');
  });

  it('cancels again later when there was no connection at sign-out', async () => {
    await turnOnPush('ama', same);
    unregister.mockRejectedValueOnce(new Error('offline'));
    await expect(turnOffPush('ama')).rejects.toThrow('offline');
    expect(await pushState('ama')).toBe('off');
    await keepPushFor('ama');
    expect(unregister).toHaveBeenCalledTimes(2);
    await keepPushFor('ama');
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('cancels after a registration that was still running at sign-out', async () => {
    let answer: (value: { error: null }) => void = () => undefined;
    rpc.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const on = turnOnPush('ama', same);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    const off = turnOffPush('ama');
    answer({ error: null });
    await Promise.all([on, off]);
    expect(await pushState('ama')).toBe('off');
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('stops the library from connecting this phone again by itself, also without a connection', async () => {
    await turnOnPush('ama', same);
    unregister.mockRejectedValueOnce(new Error('offline'));
    await expect(turnOffPush('ama')).rejects.toThrow('offline');
    expect(autoRegister).toHaveBeenCalledWith(false);
    expect(autoRegister.mock.invocationCallOrder[0]).toBeLessThan(
      unregister.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('cancels when the person is no longer signed in, even if the sign-out was never seen', async () => {
    await turnOnPush('ama', same);
    await keepPushFor('ama');
    expect(unregister).not.toHaveBeenCalled();
    await keepPushFor(null);
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(await pushState('ama')).toBe('off');
  });

  it('cancels the notices of the person before when somebody else signs in', async () => {
    await turnOnPush('ama', same);
    await keepPushFor('bih');
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(await turnOnPush('bih', same)).toBe('on');
    expect(registerDevice).toHaveBeenLastCalledWith('bih');
    await keepPushFor('bih');
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('cancels when the phone could not be registered for this person', async () => {
    registerDevice.mockRejectedValueOnce(new Error('refused'));
    await expect(turnOnPush('bih', same)).rejects.toThrow('refused');
    expect(await pushState('bih')).toBe('off');
    await keepPushFor('bih');
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('asks the server to forget this phone before a sign-out, only when notices were on', async () => {
    await endPushBeforeSignOut('ama');
    expect(rpc).not.toHaveBeenCalled();
    await turnOnPush('ama', same);
    await endPushBeforeSignOut('ama');
    expect(rpc).toHaveBeenLastCalledWith('revoke_push_token', { p_device_id: 'device' });
    await keepPushFor(null);
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('also asks the server when the answer to the registration was lost', async () => {
    rpc.mockRejectedValueOnce(new Error('timeout'));
    await expect(turnOnPush('ama', same)).rejects.toThrow('timeout');
    await endPushBeforeSignOut('ama');
    expect(rpc).toHaveBeenLastCalledWith('revoke_push_token', { p_device_id: 'device' });
  });

  it('does not hold a sign-out up when the server does not answer', async () => {
    await turnOnPush('ama', same);
    vi.useFakeTimers();
    try {
      rpc.mockReturnValueOnce(new Promise(() => undefined));
      const ended = endPushBeforeSignOut('ama');
      await vi.advanceTimersByTimeAsync(3_000);
      await ended;
      await keepPushFor(null);
      expect(unregister).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('contacts nobody when another person is signed in by the time permission is given', async () => {
    expect(await turnOnPush('ama', () => false)).toBe('off');
    expect(registerDevice).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
