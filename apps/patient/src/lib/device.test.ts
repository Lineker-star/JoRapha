import { expect, it, vi } from 'vitest';

import { getDeviceId } from './device';

const stored = vi.hoisted(() => new Map<string, string>());
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(stored.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void stored.set(k, v)),
  },
}));

it('keeps one id per account: the server refuses an id that belongs to somebody else', async () => {
  const ama = await getDeviceId('ama');
  expect(await getDeviceId('bih')).not.toBe(ama);
  expect(await getDeviceId('ama')).toBe(ama);
});
