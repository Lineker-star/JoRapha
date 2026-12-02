import { withoutRemoved } from '@jorapha/domain';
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
const NONE = { places: [] };
const REMOVED = {
  places: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      removed_at: '2026-11-02T10:00:00.000Z',
      active: true,
    },
  ],
};
const DAY1 = '2026-11-01T10:00:00+00:00';
const DAY2 = '2026-11-02T10:00:00+00:00';

const full = (version: string, generated_at: string) => ({
  schema: 1,
  version,
  generated_at,
  server_time: DAY2,
  updates_paused: false,
  removals: NONE,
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
    removals: NONE,
    facilities: [],
  });

/** An in-memory file with switchable faults. */
function setup(initial: string | null = null) {
  const file = { json: initial, removals: null as string | null, damaged: false };
  const fault: { open?: Error; write?: Error; small?: Error; remove?: Error; probe?: Error } = {};
  const clock = { now: 0 };
  const closed = vi.fn();
  const deleteFile = vi.fn(() => {
    if (fault.remove) return Promise.reject(fault.remove);
    file.json = null;
    file.removals = null;
    file.damaged = false;
    return Promise.resolve();
  });
  const damage = new Error('file is not a database');
  const open = vi.fn((): Promise<Connection> => {
    if (fault.open) return Promise.reject(fault.open);
    return Promise.resolve({
      read: () =>
        file.damaged
          ? Promise.reject(damage)
          : Promise.resolve({ list: file.json, removals: file.removals }),
      writeRemovals: (json) => {
        if (fault.small) return Promise.reject(fault.small);
        file.removals = json;
        return Promise.resolve();
      },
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
  const fetchRemovals = vi.fn<CacheDeps['fetchRemovals']>(() => Promise.resolve(NONE));
  const isFileUnreadable = vi.fn(() =>
    fault.probe ? Promise.reject(fault.probe) : Promise.resolve(file.damaged),
  );
  const deps: CacheDeps = {
    open,
    deleteFile,
    fetchSnapshot,
    fetchRemovals,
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
    fetchRemovals,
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

describe('safety removals', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const place = {
    id: ID,
    name: 'Test Facility (synthetic)',
    facility_type: 'hospital',
    services: [],
    address: null,
    town: null,
    region: null,
    hours: null,
    hours_updated_at: null,
    hours_source: null,
    phone: null,
    last_verified_at: '2026-11-01T08:00:00.000Z',
    last_verified_source: 'site_visit',
    lat: 4.58,
    lng: 13.68,
  };
  const withPlace = () =>
    JSON.stringify({ ...(JSON.parse(storedJson(V1, DAY1)) as object), facilities: [place] });
  /** What a phone shows after it is restarted without a connection. */
  const afterRestart = async (file: { json: string | null; removals: string | null }) => {
    const s = setup(file.json);
    s.file.removals = file.removals;
    const { directory } = await s.cache.read();
    return directory ? withoutRemoved(directory).map((f) => f.id) : null;
  };
  const full507 = new Error('database or disk is full');

  it('are shown and saved on their own while the download is still waiting', async () => {
    const s = setup(withPlace());
    const before = s.file.json;
    s.fetchRemovals.mockResolvedValue(REMOVED);
    s.fetchSnapshot.mockReturnValue(new Promise(() => undefined));
    const seen = vi.fn();
    s.cache.subscribe(seen);
    void s.cache.refresh();
    await vi.waitFor(() => expect(s.file.removals).toContain('"active":true'));
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({
        directory: expect.objectContaining({ removals: REMOVED }) as object,
      }),
    );
    expect(s.file.json).toBe(before); // the large list is not written again
    expect(await afterRestart(s.file)).toEqual([]);
  });

  it('that could not be saved are saved later, with the same answer and a failed download', async () => {
    const s = setup(withPlace());
    Object.assign(s.fault, { small: full507, write: full507, remove: full507 });
    s.fetchRemovals.mockResolvedValue(REMOVED);
    s.fetchSnapshot.mockRejectedValue(new SnapshotError('server'));
    expect(await s.cache.refresh()).toMatchObject({ saved: false });
    expect((await s.cache.read()).directory?.removals).toEqual(REMOVED);
    expect(await afterRestart(s.file)).toEqual([ID]); // not saved anywhere yet
    s.fault = Object.assign(s.fault, { small: undefined, write: undefined, remove: undefined });
    expect(await s.cache.checkRemovals()).toBeNull();
    expect(await afterRestart(s.file)).toEqual([]);
    expect((await s.cache.read()).saved).toBe(true);
  });

  it('are saved later even without any answer from the server', async () => {
    const s = setup(withPlace());
    Object.assign(s.fault, { small: full507, remove: full507 });
    s.fetchRemovals.mockResolvedValueOnce(REMOVED);
    await s.cache.checkRemovals();
    s.fault = Object.assign(s.fault, { small: undefined, remove: undefined });
    s.fetchRemovals.mockRejectedValue(new SnapshotError('offline'));
    await s.cache.checkRemovals();
    expect(await afterRestart(s.file)).toEqual([]);
  });

  it('that cannot be saved at all delete the saved list, which comes back when space does', async () => {
    const s = setup(withPlace());
    Object.assign(s.fault, { small: full507, write: full507 });
    s.fetchRemovals.mockResolvedValue(REMOVED);
    await s.cache.checkRemovals();
    expect(s.deleteFile).toHaveBeenCalledTimes(1);
    expect(await afterRestart(s.file)).toBeNull(); // no list, rather than the removed place
    expect(await s.cache.read()).toMatchObject({ saved: false, directory: { version: V1 } });
    s.fault = Object.assign(s.fault, { small: undefined, write: undefined });
    await s.cache.checkRemovals();
    expect(await afterRestart(s.file)).toEqual([]);
    expect((await s.cache.read()).saved).toBe(true);
  });

  it('that arrive with a list are saved on their own when the list cannot be saved', async () => {
    for (const answer of [
      { ...full(V2, DAY2), count: 1, facilities: [place], removals: REMOVED },
      { ...unchanged(V1, DAY2), removals: REMOVED },
    ]) {
      const s = setup(withPlace());
      s.fault.write = full507;
      s.fetchSnapshot.mockResolvedValue(answer);
      expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: false });
      expect(s.deleteFile).not.toHaveBeenCalled();
      expect(await afterRestart(s.file)).toEqual([]);
    }
  });

  it('are saved at once when deleting the old list frees enough space', async () => {
    const s = setup(withPlace());
    Object.assign(s.fault, { small: full507, write: full507 });
    s.deleteFile.mockImplementationOnce(() => {
      s.file.json = null;
      s.fault.write = undefined as unknown as Error;
      return Promise.resolve();
    });
    s.fetchRemovals.mockResolvedValue(REMOVED);
    await s.cache.checkRemovals();
    expect(await afterRestart(s.file)).toEqual([]);
    expect((JSON.parse(s.file.json ?? '') as { version: string }).version).toBe(V1);
    expect((await s.cache.read()).saved).toBe(true);
  });

  it('that cannot be saved delete a list that could not be read, as it may contain the place', async () => {
    const s = setup(withPlace());
    s.file.damaged = true;
    Object.assign(s.fault, { small: full507, write: full507, probe: new Error('busy') });
    s.fetchSnapshot.mockResolvedValue({
      ...full(V2, DAY2),
      count: 1,
      facilities: [place],
      removals: REMOVED,
    });
    expect(await s.cache.refresh()).toMatchObject({ updated: true, saved: false });
    expect(s.deleteFile).toHaveBeenCalled();
    expect(await afterRestart(s.file)).toBeNull(); // no list, rather than the removed place
  });

  it('that were saved but are damaged show the removals warning, never nothing', async () => {
    for (const damaged of ['{"places":"x"}', 'not json', '[]']) {
      const s = setup(withPlace());
      s.file.removals = damaged;
      expect(await s.cache.read()).toMatchObject({
        removalsFailed: true,
        directory: { version: V1 },
      });
    }
    const s = setup(withPlace());
    s.file.removals = JSON.stringify(REMOVED);
    expect(await s.cache.read()).toMatchObject({ removalsFailed: false });
  });

  it('never delete the list for a place that is not in it', async () => {
    const s = setup(storedJson(V1, DAY1));
    Object.assign(s.fault, { small: full507, write: full507 });
    s.fetchRemovals.mockResolvedValue(REMOVED);
    await s.cache.checkRemovals();
    expect(s.deleteFile).not.toHaveBeenCalled();
    expect((await s.cache.read()).saved).toBe(false);
  });

  it.each(['offline', 'server', 'limited'] as const)(
    'stay when the download fails (%s)',
    async (reason) => {
      const s = setup(withPlace());
      s.fetchRemovals.mockResolvedValue(REMOVED);
      s.fetchSnapshot.mockRejectedValue(new SnapshotError(reason));
      expect(await s.cache.refresh()).toMatchObject({
        updated: false,
        failure: reason,
        directory: { confirmedAt: DAY1, removals: REMOVED },
      });
      expect(await afterRestart(s.file)).toEqual([]);
    },
  );

  it.each([
    ['too many requests', () => Promise.reject(new SnapshotError('limited'))],
    ['a server problem', () => Promise.reject(new SnapshotError('server'))],
    ['an unusable answer', () => Promise.resolve('<html>')],
  ])('%s is reported and does not stop the download', async (_name, fetchRemovals) => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchRemovals.mockImplementation(fetchRemovals);
    s.fetchSnapshot.mockResolvedValue({ ...full(V2, DAY2), removals: REMOVED });
    expect(await s.cache.refresh()).toMatchObject({
      updated: true,
      removalsFailed: true,
      directory: { version: V2, removals: REMOVED },
    });
  });

  it('are taken from a snapshot whose list is refused', async () => {
    const s = setup(storedJson(V2, DAY2));
    s.fetchSnapshot.mockResolvedValue({ ...full(V1, DAY1), removals: REMOVED });
    expect(await s.cache.refresh()).toMatchObject({
      updated: false,
      directory: { version: V2, confirmedAt: DAY2, removals: REMOVED },
    });
    expect(s.file.removals).toContain('"active":true');
  });

  it('are asked for again after each download, with a new request', async () => {
    for (const end of [
      () => Promise.resolve(full(V2, DAY2)),
      () => Promise.reject(new SnapshotError('server')),
      () => Promise.resolve('<html>'),
    ]) {
      const s = setup(withPlace());
      s.fetchSnapshot.mockImplementation(() => {
        s.fetchRemovals.mockResolvedValue(REMOVED); // removed during the download
        return end();
      });
      await s.cache.refresh();
      await vi.waitFor(() => expect(s.file.removals).toContain('"active":true'));
      expect(s.fetchRemovals).toHaveBeenCalledTimes(2);
    }
  });

  it('are also asked for after the first download', async () => {
    const s = setup();
    s.fetchRemovals.mockResolvedValue(REMOVED);
    s.fetchSnapshot.mockResolvedValue(full(V1, DAY1));
    await s.cache.refresh();
    await vi.waitFor(() => expect(s.file.removals).toContain('"active":true'));
    expect(s.fetchRemovals).toHaveBeenCalledTimes(1);
  });

  it('a refresh does not trust an older request that found no connection', async () => {
    const s = setup(storedJson(V1, DAY1));
    let fail: (error: Error) => void = () => undefined;
    s.fetchRemovals.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    const old = s.cache.checkRemovals();
    await vi.waitFor(() => expect(s.fetchRemovals).toHaveBeenCalledTimes(1));
    s.fetchSnapshot.mockResolvedValue(full(V2, DAY2));
    const refreshed = s.cache.refresh();
    await new Promise((resolve) => setTimeout(resolve, 0)); // the refresh now shares the old request
    fail(new SnapshotError('offline'));
    expect(await old).toBe('offline');
    expect(await refreshed).toMatchObject({ updated: true, directory: { version: V2 } });
  });

  it('a refresh without a connection waits for one time-out only', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchRemovals.mockRejectedValue(new SnapshotError('offline'));
    expect(await s.cache.refresh()).toMatchObject({ failure: 'offline', removalsFailed: true });
    expect(s.fetchRemovals).toHaveBeenCalledTimes(1);
    expect(s.fetchSnapshot).not.toHaveBeenCalled();
  });

  it('that arrive before the download ends are not lost', async () => {
    const s = setup(withPlace());
    let finish: (answer: unknown) => void = () => undefined;
    s.fetchSnapshot.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const refreshed = s.cache.refresh();
    await vi.waitFor(() => expect(s.fetchSnapshot).toHaveBeenCalled());
    s.fetchRemovals.mockResolvedValueOnce(REMOVED);
    await s.cache.checkRemovals(); // finished BEFORE the download
    finish({ ...full(V2, DAY2), count: 1, facilities: [place] }); // made before the removal
    expect((await refreshed).directory).toMatchObject({ version: V2, removals: REMOVED });
    expect(await afterRestart(s.file)).toEqual([]);
  });

  it('that arrive during a slow save are saved after it, never overwritten by it', async () => {
    const s = setup(withPlace());
    const writes: { kind: string; json: string; done: () => void }[] = [];
    const disk = { json: withPlace(), removals: null as string | null };
    s.open.mockResolvedValue({
      read: () => Promise.resolve({ list: disk.json, removals: disk.removals }),
      write: (json) =>
        new Promise((resolve) => {
          const done = () => {
            disk.json = json;
            resolve();
          };
          writes.push({ kind: 'list', json, done });
        }),
      writeRemovals: (json) =>
        new Promise((resolve) => {
          const done = () => {
            disk.removals = json;
            resolve();
          };
          writes.push({ kind: 'removals', json, done });
        }),
      close: () => undefined,
    });
    s.fetchSnapshot.mockResolvedValue({ ...full(V2, DAY2), count: 1, facilities: [place] });
    const refreshed = s.cache.refresh();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    s.fetchSnapshot.mockRejectedValue(new SnapshotError('server'));
    s.fetchRemovals.mockResolvedValue(REMOVED);
    const seen = vi.fn();
    s.cache.subscribe(seen);
    const refusedLater = s.cache.checkRemovals();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writes).toHaveLength(1); // one write at a time
    // Finish every write, the newest first whenever several are waiting.
    let next = 0;
    const finishAll = setInterval(() => {
      for (const w of writes.slice(next).reverse()) w.done();
      next = writes.length;
    }, 0);
    await Promise.all([refreshed, refusedLater]);
    await vi.waitFor(() => expect(disk.removals ?? '').toContain('"active":true'));
    clearInterval(finishAll);
    expect(await afterRestart(disk)).toEqual([]);
    expect((JSON.parse(disk.json) as { version: string }).version).toBe(V2);
  });

  it('are not asked for again for a minute after "too many requests"', async () => {
    const s = setup(storedJson(V1, DAY1));
    s.fetchRemovals.mockRejectedValueOnce(new SnapshotError('limited'));
    expect(await s.cache.checkRemovals()).toBe('limited');
    expect(await s.cache.checkRemovals()).toBe('limited');
    expect(s.fetchRemovals).toHaveBeenCalledTimes(1);
    expect((await s.cache.read()).removalsFailed).toBe(true);
    s.clock.now = LIMITED_PAUSE_MS;
    expect(await s.cache.checkRemovals()).toBeNull();
    expect((await s.cache.read()).removalsFailed).toBe(false);
  });

  it('are not needed without a list', async () => {
    const s = setup();
    expect(await s.cache.checkRemovals()).toBeNull();
    expect(s.fetchRemovals).not.toHaveBeenCalled();
  });
});

describe('a file that cannot be opened at first', () => {
  it('is not reported as "no saved list", and is shown as soon as it opens', async () => {
    const s = setup(storedJson(V2, DAY2));
    s.fault.open = new Error('keystore');
    expect(await s.cache.read()).toMatchObject({ directory: null, unreadable: true });
    delete s.fault.open;
    const seen = vi.fn();
    s.cache.subscribe(seen);
    await s.cache.checkRemovals();
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({
        unreadable: false,
        directory: expect.objectContaining({ version: V2 }) as object,
      }),
    );
  });

  it('is never replaced by an older list', async () => {
    const s = setup(storedJson(V2, DAY2));
    s.fault.open = new Error('keystore');
    s.fetchSnapshot.mockImplementation(() => {
      delete s.fault.open; // it opens again during the download
      return Promise.resolve(full(V1, DAY1));
    });
    expect(await s.cache.refresh()).toMatchObject({
      updated: false,
      directory: { version: V2, confirmedAt: DAY2 },
    });
    expect(s.file.json).toBe(storedJson(V2, DAY2));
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
            ? new Promise<{ list: null; removals: null }>((_resolve, reject) => {
                failRead.push(reject);
              })
            : Promise.resolve({ list: null, removals: null }),
        writeRemovals: () => Promise.resolve(),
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
      fetchRemovals: () => Promise.resolve(NONE),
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
    // The first connection (used until it fails), then a fresh one for each new attempt; all of them are closed.
    await vi.waitFor(() => expect(s.closed.mock.calls.length).toBe(s.open.mock.calls.length));
    expect(s.open.mock.calls.length).toBeGreaterThanOrEqual(2);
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
