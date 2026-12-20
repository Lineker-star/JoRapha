import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let next = 0;
vi.mock('expo-crypto', () => ({
  randomUUID: () => `id-${++next}`,
  getRandomBytesAsync: vi.fn(),
}));
vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void store.delete(k)),
  },
}));

const { forgetDeviceId, getDeviceId } = await import('./deviceIdentity');

beforeEach(() => {
  store.clear();
  next = 0;
});

describe('device id per account', () => {
  it('each CHW keeps their own id on a shared phone', async () => {
    const a = await getDeviceId('chw-a');
    const b = await getDeviceId('chw-b');
    expect(a).not.toBe(b);
    expect(await getDeviceId('chw-a')).toBe(a); // taking the phone back reuses the registration
  });

  it('the recorded owner of an older install adopts its phone-wide id', async () => {
    store.set('jorapha.device.id', 'legacy');
    store.set('jorapha.db.owner', 'chw-a');
    expect(await getDeviceId('chw-a')).toBe('legacy');
    expect(store.has('jorapha.device.id')).toBe(false);
  });

  it('nobody else adopts it', async () => {
    store.set('jorapha.device.id', 'legacy');
    store.set('jorapha.db.owner', 'chw-a');
    expect(await getDeviceId('chw-b')).not.toBe('legacy');
  });

  it('a revoked id is replaced', async () => {
    const a = await getDeviceId('chw-a');
    await forgetDeviceId('chw-a');
    expect(await getDeviceId('chw-a')).not.toBe(a);
  });
});
