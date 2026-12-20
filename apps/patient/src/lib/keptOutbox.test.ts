import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('./secureStorage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void store.delete(k)),
  },
}));
const askDeviceStatus = vi.fn<(userId: string) => Promise<'revoked' | 'active' | 'unknown'>>();
const forgetDeviceId = vi.fn<(userId: string) => Promise<void>>(() => Promise.resolve());
vi.mock('./device', () => ({
  askDeviceStatus: (id: string) => askDeviceStatus(id),
  forgetDeviceId: (id: string) => forgetDeviceId(id),
}));
const eraseOutbox = vi.fn<(userId: string) => Promise<void>>(() => Promise.resolve());
vi.mock('./outboxStore', () => ({ eraseOutbox: (id: string) => eraseOutbox(id) }));

const { eraseIfRevoked, keepAfterServerSignOut, settleOnSignIn } = await import('./keptOutbox');

beforeEach(() => {
  store.clear();
  askDeviceStatus.mockReset();
  eraseOutbox.mockClear();
  forgetDeviceId.mockClear();
});

describe('requests kept after a sign-out the person did not ask for (0058)', () => {
  it('keeps them when the server ended the session and this phone is not revoked', async () => {
    askDeviceStatus.mockResolvedValue('active');
    await keepAfterServerSignOut('patient-a');
    expect(eraseOutbox).not.toHaveBeenCalled();
    // The same person signs in again: their requests continue.
    await settleOnSignIn('patient-a');
    expect(eraseOutbox).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('keeps them while the answer is unclear (offline), and erases once the phone is known to be revoked', async () => {
    askDeviceStatus.mockResolvedValue('unknown');
    await keepAfterServerSignOut('patient-a');
    expect(eraseOutbox).not.toHaveBeenCalled();
    askDeviceStatus.mockResolvedValue('revoked');
    await eraseIfRevoked();
    expect(eraseOutbox).toHaveBeenCalledWith('patient-a');
    expect(store.size).toBe(0);
  });

  it('erases them at once on a revoked (stolen) phone, and forgets the revoked device id', async () => {
    askDeviceStatus.mockResolvedValue('revoked');
    await keepAfterServerSignOut('patient-a');
    expect(eraseOutbox).toHaveBeenCalledWith('patient-a');
    expect(forgetDeviceId).toHaveBeenCalledWith('patient-a');
  });

  it('erases them when another account signs in on this phone', async () => {
    askDeviceStatus.mockResolvedValue('active');
    await keepAfterServerSignOut('patient-a');
    await settleOnSignIn('patient-b');
    expect(eraseOutbox).toHaveBeenCalledWith('patient-a');
    expect(store.size).toBe(0);
  });

  it('does nothing at start when nothing is kept', async () => {
    await eraseIfRevoked();
    expect(askDeviceStatus).not.toHaveBeenCalled();
    expect(eraseOutbox).not.toHaveBeenCalled();
  });
});
