import { describe, expect, it, vi } from 'vitest';

import {
  type CacheDeps,
  type Connection,
  createDirectoryCache,
  isUnreadableError,
  LIMITED_PAUSE_MS,
  provesDamage,
  SnapshotError,
} from './directoryCache';

const V1 = '1'.repeat(32);
const V2 = '2'.repeat(32);
const DAY1 = '2026-11-01T10:00:00+00:00';
const DAY2 = '2026-11-02T10:00:00+00:00';

const full = (version: string, generated_at: string) => ({
  schema: 1,
  version,
  generated_at,
  server_time: DAY2,
  updates_paused: false,
  count: 0,
  unchanged: false,
  facilities: [],
});
const unchanged = (version: string, generated_at: string) => ({
  ...full(version, generated_at),
  unchanged: true,
  facilities: null,
});
const storedJson = (version: string, date: string) =>
  JSON.stringify({
    version,
    confirmedAt: date,
    serverTime: date,
    receivedAt: Date.parse(date),
    updatesPaused: false,
    facilities: [],
  });

/** An in-memory file with switchable faults. */
function setup(initial: string | null = null) {
  const file = { json: initial, damaged: false };
  const fault: { open?: Error; write?: Error; probe?: Error } = {};
  const clock = { now: 0 };
  const closed = vi.fn();
  const deleteFile = vi.fn(() => {
    file.json = null;
    file.damaged = false;
    return Promise.resolve();
  });
  const damage = new Error('file is not a database');
  const open = vi.fn((): Promise<Connection> => {
    if (fault.open) return Promise.reject(fault.open);
    return Promise.resolve({
      read: () => (file.damaged ? Promise.reject(damage) : Promise.resolve(file.json)),
      write: (json) => {
        if (fault.write) return Promise.reject(fault.write);
        if (file.damaged) return Promise.reject(damage);
        file.json = json;
        return Promise.resolve();
      },
      close: closed,
    });
  });
  const fetchSnapshot = vi.fn<CacheDeps['fetchSnapshot']>();
  const isFileUnreadable = vi.fn(() =>
    fault.probe ? Promise.reject(fault.probe) : Promise.resolve(file.damaged),
  );
  const deps: CacheDeps = {
    open,
    deleteFile,
    fetchSnapshot,
    isFileUnreadable,
    elapsed: () => clock.now,
  };
  return {
    clock,
    file,
    fault,
    isFileUnreadable,
    closed,
    deleteFile,
    open,
    fetchSnapshot,
    cache: createDirectoryCache(deps),
  };
}

describe('normal use', () => {
  it('shows the saved list while the network is still waiting', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchSnapshot.mockReturnValue(new Promise(() => undefined));
    void s.cache.refresh();
    expect((await s.cache.read()).directory?.version).toBe(V1);
  });

  it('keeps the old list and its date when the update fails or is invalid', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchSnapshot.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('<html>');
    for (let i = 0; i < 2; i++) {
      const result = await s.cache.refresh();
      expect(result.updated).toBe(false);
      expect(result.directory?.confirmedAt).toBe(DAY1);
    }
    expect(s.file.json).toBe(storedJson(V1, DAY1));
  });

  it('stores a new list and sends only the known version', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchSnapshot.mockResolvedValue(full(V2, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: true });
    expect(s.fetchSnapshot).toHaveBeenCalledWith(V1);
    expect(s.file.json).toContain(V2);
  });
});

describe('failed updates', () => {
  it.each([
    ['offline', new SnapshotError('offline')],
    ['server', new SnapshotError('server')],
    ['server', new Error('anything else')],
  ])('says %s, with or without a saved list', async (failure, error) => {
    for (const initial of [null, storedJson(V1, DAY1)]) {
      const s = setup(initial);
      s.fetchSnapshot.mockRejectedValue(error);
      expect(await s.cache.refresh()).toMatchObject({ updated: false, failure });
    }
  });

  it('reports an unusable answer as a server problem', async () => {
    const s = setup();
    s.fetchSnapshot.mockResolvedValue('<html>');
    expect(await s.cache.refresh()).toMatchObject({ directory: null, failure: 'server' });
  });

  it('waits after "too many requests", keeps the saved list, then works again', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchSnapshot.mockRejectedValueOnce(new SnapshotError('limited'));
    const limited = { failure: 'limited', directory: { version: V1, confirmedAt: DAY1 } };
    expect(await s.cache.refresh()).toMatchObject(limited);
    s.clock.now = LIMITED_PAUSE_MS - 1;
    expect(await s.cache.refresh()).toMatchObject(limited);
    expect(s.fetchSnapshot).toHaveBeenCalledTimes(1);
    s.clock.now = LIMITED_PAUSE_MS;
    s.fetchSnapshot.mockResolvedValueOnce(full(V2, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, failure: null });
  });

  it('accepts a paused list without moving its date, also after a restart', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchSnapshot.mockResolvedValue({ ...unchanged(V1, DAY1), updates_paused: true });
    for (let i = 0; i < 2; i++) await s.cache.refresh();
    const restarted = setup(s.file.json);
    expect((await restarted.cache.read()).directory).toMatchObject({
      confirmedAt: DAY1,
      updatesPaused: true,
    });
  });
});

describe('overlapping and late answers', () => {
  it('shares one refresh between callers', async () => {
    const s = setup();
    s.fetchSnapshot.mockResolvedValue(full(V1, DAY1));
    await Promise.all([s.cache.refresh(), s.cache.refresh()]);
    expect(s.fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a full list', full(V1, DAY1)],
    ['an "unchanged" answer', unchanged(V2, DAY1)],
  ])('refuses %s that is older than the current one', async (_name, late) => {
    const s = setup(storedJson(V2, DAY2));
    s.fetchSnapshot.mockResolvedValue(late);
    const result = await s.cache.refresh();
    expect(result).toMatchObject({ updated: false, directory: { version: V2, confirmedAt: DAY2 } });
    expect(s.file.json).toBe(storedJson(V2, DAY2));
  });
});

describe('recovery', () => {
  it('replaces a damaged file, or one whose key is lost, once a valid list is here', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.file.damaged = true;
    expect((await s.cache.read()).directory).toBeNull();
    expect(s.deleteFile).not.toHaveBeenCalled();
    s.fetchSnapshot.mockResolvedValue(full(V2, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: true });
    expect(s.deleteFile).toHaveBeenCalledTimes(1);
    expect(s.file.json).toContain(V2);
  });

  it('keeps the file when two checks disagree', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fault.write = new Error('disk I/O error');
    s.isFileUnreadable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    s.fetchSnapshot.mockResolvedValue(full(V2, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: false });
    expect(s.isFileUnreadable).toHaveBeenCalledTimes(2);
    expect(s.deleteFile).not.toHaveBeenCalled();
    expect(s.file.json).toBe(storedJson(V1, DAY1));
  });

  it('a late failure closes only its own connection, not a newer one', async () => {
    const closed: number[] = [];
    const failRead: ((error: Error) => void)[] = [];
    let finishWrite: () => void = () => undefined;
    let count = 0;
    const open = vi.fn((): Promise<Connection> => {
      const id = ++count;
      return Promise.resolve({
        read: () =>
          id === 1
            ? new Promise<string | null>((_resolve, reject) => {
                failRead.push(reject);
              })
            : Promise.resolve(null),
        write: () =>
          id === 1
            ? Promise.reject(new Error('database is locked'))
            : new Promise<void>((resolve) => {
                finishWrite = resolve;
              }),
        close: () => {
          closed.push(id);
        },
      });
    });
    const cache = createDirectoryCache({
      open,
      isFileUnreadable: () => Promise.resolve(false),
      deleteFile: () => Promise.reject(new Error('must not be called')),
      fetchSnapshot: () => Promise.resolve(full(V1, DAY1)),
      elapsed: () => 0,
    });
    // Two readers on connection 1: the first fails and lets the refresh go on, the second fails late.
    const refreshed = cache.refresh();
    await vi.waitFor(() => expect(failRead).toHaveLength(1));
    const lateRead = cache.read();
    await vi.waitFor(() => expect(failRead).toHaveLength(2));
    failRead[0]?.(new Error('read failed'));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    failRead[1]?.(new Error('late failure'));
    await lateRead;
    expect(closed).not.toContain(2);
    finishWrite();
    expect(await refreshed).toMatchObject({ updated: true, saved: true });
  });

  it('never deletes a damaged file without a valid replacement', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.file.damaged = true;
    s.fetchSnapshot.mockRejectedValue(new Error('offline'));
    await s.cache.refresh();
    expect(s.deleteFile).not.toHaveBeenCalled();
  });

  it.each([
    ['a full disk', { write: new Error('database or disk is full') }],
    ['a busy database', { write: new Error('database is locked') }],
    ['a locked key store', { open: new Error('keystore'), probe: new Error('keystore') }],
    ['inactive encryption', { open: new Error('SQLCipher is not active') }],
  ])('never deletes a readable list because of %s', async (_name, faults) => {
    const s = setup(storedJson(V1, DAY1));
    Object.assign(s.fault, faults);
    s.fetchSnapshot.mockResolvedValue(full(V2, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: false });
    expect(s.deleteFile).not.toHaveBeenCalled();
    expect(s.file.json).toBe(storedJson(V1, DAY1));
  });

  it('reopens after an error instead of reusing the failed connection', async () => {
    const s = setup();
    s.fault.write = new Error('database is locked');
    s.fetchSnapshot.mockResolvedValue(full(V1, DAY1));
    await s.cache.refresh();
    expect(s.closed).toHaveBeenCalledTimes(2);
    // The first connection (used until it fails) and one fresh one; both are closed.
    expect(s.open).toHaveBeenCalledTimes(2);
  });

  it('a failed opening works again later', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fault.open = new Error('keystore');
    expect((await s.cache.read()).directory).toBeNull();
    delete s.fault.open;
    expect((await s.cache.read()).directory?.version).toBe(V1);
  });
});

describe('a list that could not be saved', () => {
  it('is still reported as not saved after a failed update, then saved when unchanged', async () => {
    const s = setup();
    s.fault.write = new Error('database or disk is full');
    s.fetchSnapshot.mockResolvedValueOnce(full(V1, DAY1));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: false });

    s.fetchSnapshot.mockRejectedValueOnce(new Error('offline'));
    expect(await s.cache.refresh()).toMatchObject({ updated: false, saved: false });
    // Reopening the screen still says that it is not saved.
    expect(await s.cache.read()).toMatchObject({ directory: { version: V1 }, saved: false });

    delete s.fault.write;
    s.fetchSnapshot.mockResolvedValueOnce(unchanged(V1, DAY2));
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: true });
    expect(s.file.json).toContain(DAY2);
  });
});

describe('proof that a file is unreadable', () => {
  it('accepts only wrong-key and damage errors', () => {
    expect(isUnreadableError(new Error('[op-sqlite] file is not a database'))).toBe(true);
    expect(isUnreadableError(new Error('database disk image is malformed'))).toBe(true);
    for (const text of ['database is locked', 'disk I/O error', 'database or disk is full', '']) {
      expect(isUnreadableError(new Error(text)), text).toBe(false);
    }
  });

  it('accepts only failed page checks, not failed reads', () => {
    expect(provesDamage([{ cipher_integrity_check: 'HMAC verification failed for page 4' }])).toBe(
      true,
    );
    expect(
      provesDamage([{ cipher_integrity_check: 'error reading 4096 bytes from file page 4' }]),
    ).toBe(false);
    expect(provesDamage([])).toBe(false);
  });
});
