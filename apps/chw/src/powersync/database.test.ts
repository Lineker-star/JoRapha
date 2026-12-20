import { beforeEach, describe, expect, it, vi } from 'vitest';

const identity = vi.hoisted(() => ({
  owner: null as string | null,
  forgotten: 0,
  legacyDropped: 0,
}));
vi.mock('@op-engineering/op-sqlite', () => ({ open: vi.fn() }));
vi.mock('@powersync/react-native', () => ({ PowerSyncDatabase: vi.fn() }));
vi.mock('react-native', () => ({ NativeModules: {} }));
vi.mock('./schema', () => ({ AppSchema: {} }));
vi.mock('../lib/deviceIdentity', () => ({
  getDatabaseKey: vi.fn(),
  markDatabaseCreated: vi.fn(),
  getDatabaseOwner: () => Promise.resolve(identity.owner),
  setDatabaseOwner: (id: string) => {
    identity.owner = id;
    return Promise.resolve();
  },
  forgetDeviceId: () => {
    identity.forgotten++;
    return Promise.resolve();
  },
  forgetLegacyDeviceId: () => {
    identity.legacyDropped++;
    return Promise.resolve();
  },
}));

const { ensureOwner, purgeDatabase } = await import('./database');

function fakeDb(pending: number) {
  return {
    cleared: 0,
    get: () => Promise.resolve({ n: pending }),
    execute: () => Promise.resolve(),
    disconnectAndClear() {
      this.cleared++;
      return Promise.resolve();
    },
  };
}
const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as Parameters<typeof ensureOwner>[0];

beforeEach(() => {
  identity.owner = null;
  identity.forgotten = 0;
  identity.legacyDropped = 0;
});

describe('device id and ownership', () => {
  it('keeps the device id when the same CHW signs in again', async () => {
    identity.owner = 'chw-a';
    const db = fakeDb(0);
    expect(await ensureOwner(asDb(db), 'chw-a')).toBe(true);
    expect(identity.legacyDropped).toBe(0);
    expect(db.cleared).toBe(0);
  });

  it('wipes and drops the phone-wide id when another CHW takes the phone', async () => {
    identity.owner = 'chw-a';
    const db = fakeDb(0);
    expect(await ensureOwner(asDb(db), 'chw-b')).toBe(true);
    expect(db.cleared).toBe(1);
    expect(identity.legacyDropped).toBe(1);
    expect(identity.forgotten).toBe(0); // chw-a keeps their own id for when they take the phone back
    expect(identity.owner).toBe('chw-b');
  });

  it('drops the phone-wide id for the first recorded owner (older installs)', async () => {
    expect(await ensureOwner(asDb(fakeDb(0)), 'chw-b')).toBe(true);
    expect(identity.legacyDropped).toBe(1);
  });

  it('changes nothing while another CHW has unsent records', async () => {
    identity.owner = 'chw-a';
    const db = fakeDb(2);
    expect(await ensureOwner(asDb(db), 'chw-b')).toBe(false);
    expect(db.cleared).toBe(0);
    expect(identity.legacyDropped).toBe(0);
    expect(identity.owner).toBe('chw-a');
  });

  it('a plain sign-out keeps the device id; a revocation drops it', async () => {
    await purgeDatabase({ forgetDeviceOf: null });
    expect(identity.forgotten).toBe(0);
    await purgeDatabase({ forgetDeviceOf: 'chw-a' });
    expect(identity.forgotten).toBe(1);
  });

  it('the owner check waits for a purge in progress', async () => {
    identity.owner = 'chw-a';
    const order: string[] = [];
    const purge = purgeDatabase({ forgetDeviceOf: 'chw-a' }).then(() => order.push('purged'));
    const check = ensureOwner(asDb(fakeDb(0)), 'chw-a').then(() => order.push('checked'));
    await Promise.all([purge, check]);
    expect(order).toEqual(['purged', 'checked']);
  });
});
