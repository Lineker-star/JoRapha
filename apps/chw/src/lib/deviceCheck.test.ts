import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('expo-crypto', () => ({
  randomUUID: () => 'device-1',
  getRandomBytesAsync: (n: number) => Promise.resolve(new Uint8Array(n).fill(7)),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  // A stand-in digest: 64 lowercase hex characters derived from the input, never the input itself.
  digestStringAsync: (_a: string, v: string) =>
    Promise.resolve(
      Array.from(v, (c) => c.charCodeAt(0).toString(16))
        .join('')
        .padEnd(64, '0')
        .slice(0, 64),
    ),
}));
vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void store.delete(k)),
  },
}));
const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { schema: () => ({ rpc }) } }));

const { askDeviceStatus, sendDeviceCheck } = await import('./deviceCheck');
const { forgetDeviceId, getDeviceId } = await import('./deviceIdentity');

beforeEach(() => {
  store.clear();
  rpc.mockReset();
});

describe('revocation check without a session (0058)', () => {
  it('sends only the hash of the secret, and the same one on a retry', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const id = await getDeviceId('chw-a');
    await sendDeviceCheck(id);
    await sendDeviceCheck(id);
    const [first, second] = rpc.mock.calls;
    const hash = (first?.[1] as { p_check_hash: string }).p_check_hash;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(second?.[1]).toEqual(first?.[1]);
    const secret = [...store.entries()].find(([k]) => k.startsWith('jorapha.device.check.'))?.[1];
    expect(secret).toBeDefined();
    expect(hash).not.toBe(secret);
  });

  it('says revoked only when the server says so; anything unclear is unknown', async () => {
    const id = await getDeviceId('chw-a');
    rpc.mockResolvedValue({ data: null, error: null });
    await sendDeviceCheck(id);
    rpc.mockResolvedValueOnce({ data: 'revoked', error: null });
    expect(await askDeviceStatus('chw-a')).toBe('revoked');
    rpc.mockResolvedValueOnce({ data: 'active', error: null });
    expect(await askDeviceStatus('chw-a')).toBe('active');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    expect(await askDeviceStatus('chw-a')).toBe('unknown');
    rpc.mockRejectedValueOnce(new Error('network'));
    expect(await askDeviceStatus('chw-a')).toBe('unknown');
  });

  it('asks nothing for a CHW with no device or no secret on this phone', async () => {
    expect(await askDeviceStatus('nobody')).toBe('unknown');
    await getDeviceId('chw-b'); // a device id, but its check was never created
    expect(await askDeviceStatus('chw-b')).toBe('unknown');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('forgets the secret with the revoked device id', async () => {
    const id = await getDeviceId('chw-a');
    rpc.mockResolvedValue({ data: null, error: null });
    await sendDeviceCheck(id);
    await forgetDeviceId('chw-a');
    expect([...store.keys()].some((k) => k.startsWith('jorapha.device.check.'))).toBe(false);
  });
});
