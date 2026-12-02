import {
  applyRemovals,
  applySnapshot,
  applySnapshotRemovals,
  isRemovals,
  parseStoredDirectory,
  parseStoredRemovals,
  type StoredDirectory,
  withoutRemoved,
} from '@jorapha/domain';

/**
 * Rules of the offline directory copy (Step 2.4), without any native module so they can be unit-tested. The wiring
 * to SQLCipher, the secure store and the network is in directoryStore.ts.
 *
 * - Only complete, valid answers that are not older than the current list are accepted (applySnapshot).
 * - One refresh at a time: a late, older answer can never replace a newer list.
 * - Safety removals are asked for first and shown as soon as they arrive: they are small, and the download that
 *   follows can be slow or fail. A problem with them never stops the download, which contains them too.
 * - Removals are also saved on their own: a small write can work when the whole list cannot be saved. Anything not
 *   saved is tried again at every check. If a removal still cannot be saved, the saved list is deleted: after a
 *   restart without a connection, no list is safer than one that shows the removed place.
 * - Otherwise, the file is deleted only when a valid new list is in memory, saving it failed twice, and two checks in a row,
 *   each on its own connection, find the file unreadable. A full disk, a locked key store, a busy file or inactive encryption never delete a readable list.
 */
export interface Connection {
  read(): Promise<{ list: string | null; removals: string | null }>;
  write(json: string): Promise<void>;
  writeRemovals(json: string): Promise<void>;
  close(): void;
}

export interface CacheDeps {
  /** Opens the encrypted database, or throws. Must never open an unencrypted one. */
  open(): Promise<Connection>;
  /** True only for a wrong key or damage, on a fresh connection. Throws or false for anything else. */
  isFileUnreadable(): Promise<boolean>;
  deleteFile(): Promise<void>;
  /** The server's answer; throws when there is none. */
  fetchSnapshot(knownVersion: string | null): Promise<unknown>;
  /** The places removed for safety; throws when there is no answer. */
  fetchRemovals(): Promise<unknown>;
  /** Time that only moves forward, unlike the phone's clock. */
  elapsed(): number;
}

export interface ReadResult {
  /** The list to show: the newest one we have. */
  directory: StoredDirectory | null;
  /** False when the latest update of that list could not be saved on this phone. */
  saved: boolean;
  /** The last check for safety removals failed. */
  removalsFailed: boolean;
  /** The file could not be opened or read: there may be a saved list. */
  unreadable: boolean;
}

/** limited: too many requests from this network. server: it answered, but not with a usable list. */
export type RefreshFailure = 'limited' | 'offline' | 'server';

/** Thrown by fetchSnapshot. Any other error counts as 'server': never "you are offline" without knowing it. */
export class SnapshotError extends Error {
  readonly reason: RefreshFailure;
  constructor(reason: RefreshFailure) {
    super(reason);
    this.reason = reason;
  }
}

export interface RefreshResult extends ReadResult {
  /** True when the server answered and its answer was accepted. The list can still be paused (updatesPaused). */
  updated: boolean;
  failure: RefreshFailure | null;
}

/** After "too many requests", the server is not asked again for this long, even if the screen is reopened. */
export const LIMITED_PAUSE_MS = 60_000;

/** SQLite/SQLCipher errors that mean "wrong key or damaged file", and nothing else. */
export function isUnreadableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /file is not a database|database disk image is malformed/i.test(message);
}

/** Rows of PRAGMA cipher_integrity_check that prove damage; a failed read can be temporary and is not proof. */
export function provesDamage(rows: readonly Record<string, unknown>[]): boolean {
  return rows.some((row) =>
    Object.values(row).some((v) => typeof v === 'string' && /HMAC verification failed/i.test(v)),
  );
}

export function createDirectoryCache(deps: CacheDeps) {
  let connection: Promise<Connection> | null = null;
  let latest: StoredDirectory | null = null;
  // What is not saved yet. The whole list contains its removals too.
  let listUnsaved = false;
  let removalsUnsaved = false;
  // What the file contains, as far as we know.
  let onDisk: StoredDirectory | null = null;
  // True until the file was read once (or replaced): it may hold an older list that a new removal must hide.
  let diskUnknown = true;
  let unreadable = false;
  let removalsFailed = false;
  let inFlight: Promise<RefreshResult> | null = null;
  let limitedUntil = -Infinity;
  let removalsLimitedUntil = -Infinity;
  let checkingRemovals: Promise<RefreshFailure | null> | null = null;
  const listeners = new Set<(result: ReadResult) => void>();
  // One save at a time, always of the newest list: a slow older save must not overwrite a newer removal.
  let saving: Promise<void> = Promise.resolve();

  const result = (): ReadResult => ({
    directory: latest,
    saved: !listUnsaved && !removalsUnsaved,
    removalsFailed,
    unreadable: unreadable && !latest,
  });
  const notify = () => {
    for (const listener of listeners) listener(result());
  };

  /** Shown at once, then saved. */
  function keep(next: StoredDirectory, changed: 'list' | 'removals'): Promise<void> {
    // Removals that arrive with a list are saved on their own too: saving the whole list can fail.
    const known = JSON.stringify(latest?.removals.places ?? []);
    if (JSON.stringify(next.removals.places) !== known) removalsUnsaved = true;
    if (changed === 'list') listUnsaved = true;
    latest = next;
    notify();
    return persist();
  }

  /** Saves what is not saved yet. Nothing to do when everything is saved. */
  function persist(): Promise<void> {
    saving = saving.then(async () => {
      if (!listUnsaved && !removalsUnsaved) return;
      await saveNewest();
      notify();
    });
    return saving;
  }

  async function saveNewest(): Promise<void> {
    const target = latest;
    if (!target) return;
    // Removals first: they are small and matter most. A change during a save is saved by its own call, next.
    if (removalsUnsaved) {
      const json = JSON.stringify(target.removals);
      const small = (c: Connection) => c.writeRemovals(json);
      if ((await write(small)) || (await write(small))) {
        if (onDisk) onDisk = { ...onDisk, removals: target.removals };
        if (latest === target) removalsUnsaved = false;
      }
    }
    if (listUnsaved && (await save(target))) {
      onDisk = target;
      diskUnknown = false;
      if (latest === target) {
        listUnsaved = false;
        removalsUnsaved = false;
      }
    }
    // A file that could not be read may still hold an older list with the removed place: it is deleted too.
    if (removalsUnsaved && latest && (onDisk || diskUnknown)) {
      if (onDisk) {
        const safe = withoutRemoved({ ...onDisk, removals: latest.removals });
        if (safe.length === withoutRemoved(onDisk).length) return;
      }
      try {
        await deps.deleteFile();
        onDisk = null;
        diskUnknown = false;
        removalsUnsaved = false;
        listUnsaved = true;
        // Deleting the old list can free enough space for the new one, which contains the removals.
        const newest = latest;
        const json = JSON.stringify(newest);
        if (await write((c) => c.write(json))) {
          onDisk = newest;
          if (latest === newest) listUnsaved = false;
        }
      } catch {
        // Tried again at the next check. Until then, the list is marked as not saved.
      }
    }
  }

  function connect(): Promise<Connection> {
    connection ??= deps.open().catch((error: unknown) => {
      connection = null;
      throw error;
    });
    return connection;
  }

  /**
   * After any database error: a SQLCipher connection that failed once stays unusable. Closes only the connection
   * that failed, never a newer one opened meanwhile.
   */
  async function disconnect(failed: Promise<Connection>): Promise<void> {
    if (connection === failed) connection = null;
    try {
      (await failed).close();
    } catch {
      // It never opened, or is already closed.
    }
  }

  async function write(task: (c: Connection) => Promise<void>): Promise<boolean> {
    const used = connect();
    try {
      await task(await used);
      return true;
    } catch {
      await disconnect(used);
      return false;
    }
  }

  async function save(directory: StoredDirectory): Promise<boolean> {
    const json = JSON.stringify(directory);
    const whole = (c: Connection) => c.write(json);
    if ((await write(whole)) || (await write(whole))) return true;
    try {
      // One check can be wrong (a failed read of the first page looks like a wrong key).
      if (!(await deps.isFileUnreadable()) || !(await deps.isFileUnreadable())) return false;
      await deps.deleteFile();
    } catch {
      return false;
    }
    return write(whole);
  }

  /** The saved list (or the newer one still in memory), without the network. Never deletes anything. */
  async function read(): Promise<ReadResult> {
    await load();
    return result();
  }

  async function load(): Promise<void> {
    if (latest) return;
    const used = connect();
    try {
      const { list, removals } = await (await used).read();
      const stored = list === null ? null : parseStoredDirectory(list);
      const savedRemovals = removals === null ? null : parseStoredRemovals(removals);
      const current =
        stored && savedRemovals !== null ? applyRemovals(stored, savedRemovals) : stored;
      unreadable = false;
      diskUnknown = false;
      // Damaged saved removals are never ignored silently: the list is shown with the removals warning.
      if (removals !== null && !isRemovals(savedRemovals)) removalsFailed = true;
      onDisk ??= current;
      // A refresh may have finished meanwhile: its list is newer.
      if (!latest && current) {
        latest = current;
        notify();
      } else if (removalsFailed) notify();
    } catch {
      unreadable = true;
      await disconnect(used);
    }
  }

  async function askForRemovals(): Promise<RefreshFailure | null> {
    await load();
    await persist(); // anything that could not be saved before
    // Without a list, there is nothing to hide: the first download brings its own removals.
    if (!latest) return null;
    if (deps.elapsed() < removalsLimitedUntil) return 'limited';
    let answer: unknown;
    try {
      answer = await deps.fetchRemovals();
    } catch (error) {
      const reason = error instanceof SnapshotError ? error.reason : 'server';
      if (reason === 'limited') removalsLimitedUntil = deps.elapsed() + LIMITED_PAUSE_MS;
      return reason;
    }
    if (!isRemovals(answer)) return 'server';
    const next = applyRemovals(latest, answer);
    if (next !== latest) await keep(next, 'removals');
    return null;
  }

  async function doCheckRemovals(): Promise<RefreshFailure | null> {
    const failure = await askForRemovals();
    if (removalsFailed !== (failure !== null)) {
      removalsFailed = failure !== null;
      notify();
    }
    return failure;
  }

  /** Only the safety removals: small enough to ask for often. Callers that arrive meanwhile share the answer. */
  function checkRemovals(): Promise<RefreshFailure | null> {
    checkingRemovals ??= doCheckRemovals().finally(() => {
      checkingRemovals = null;
    });
    return checkingRemovals;
  }

  async function doRefresh(): Promise<RefreshResult> {
    await load();
    const failed = (failure: RefreshFailure): RefreshResult => ({
      ...result(),
      updated: false,
      failure,
    });
    // No answer at all: the download would only wait again. But an older request, shared here, may have started
    // before the connection came back: then this refresh makes its own.
    const shared = checkingRemovals !== null;
    let check = await checkRemovals();
    if (check === 'offline' && shared) check = await checkRemovals();
    if (check === 'offline') return failed('offline');
    if (deps.elapsed() < limitedUntil) return failed('limited');
    let answer: unknown;
    try {
      answer = await deps.fetchSnapshot(latest?.version ?? null);
    } catch (error) {
      askAgain();
      const reason = error instanceof SnapshotError ? error.reason : 'server';
      if (reason === 'limited') limitedUntil = deps.elapsed() + LIMITED_PAUSE_MS;
      return failed(reason);
    }
    // If the file could not be read before, a newer list may still be in it.
    await load();
    const next = applySnapshot(latest, answer, Date.now());
    if (!next) {
      const safer = latest && applySnapshotRemovals(latest, answer);
      if (safer && safer !== latest) await keep(safer, 'removals');
      askAgain();
      return failed('server');
    }
    // Saved even when unchanged: it stores the new date, and a list that could not be saved before.
    await keep(next, 'list');
    askAgain();
    return { ...result(), updated: true, failure: null };
  }

  /** A place can be removed during a slow download. Never an earlier request, and nothing waits for it. */
  function askAgain(): void {
    void (checkingRemovals ?? Promise.resolve()).then(checkRemovals);
  }

  /** Asks the server for a newer list. Callers that arrive during a refresh share it. */
  function refresh(): Promise<RefreshResult> {
    inFlight ??= doRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  /** Called for every change of the list, also in the middle of a refresh. */
  function subscribe(listener: (result: ReadResult) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { read, refresh, checkRemovals, subscribe };
}
