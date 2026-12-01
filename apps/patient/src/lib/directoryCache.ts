import {
  applyRemovals,
  applySnapshot,
  applySnapshotRemovals,
  parseStoredDirectory,
  type StoredDirectory,
} from '@jorapha/domain';

/**
 * Rules of the offline directory copy (Step 2.4), without any native module so they can be unit-tested. The wiring
 * to SQLCipher, the secure store and the network is in directoryStore.ts.
 *
 * - Only complete, valid answers that are not older than the current list are accepted (applySnapshot).
 * - One refresh at a time: a late, older answer can never replace a newer list.
 * - Safety removals are asked for first and shown as soon as they arrive: they are small, and the download that
 *   follows can be slow or fail. A problem with them never stops the download, which contains them too.
 * - The file is deleted only when a valid new list is in memory, saving it failed twice, and two checks in a row,
 *   each on its own connection, find the file unreadable. A full disk, a locked key store, a busy file or inactive encryption never delete a readable list.
 */
export interface Connection {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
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
  let latestSaved = true;
  let inFlight: Promise<RefreshResult> | null = null;
  let limitedUntil = -Infinity;
  let removalsLimitedUntil = -Infinity;
  let checkingRemovals: Promise<RefreshFailure | null> | null = null;
  const listeners = new Set<(result: ReadResult) => void>();
  // One save at a time, always of the newest list: a slow older save must not overwrite a newer removal.
  let saving: Promise<void> = Promise.resolve();

  /** Shown at once, then saved. */
  function keep(next: StoredDirectory): Promise<void> {
    latest = next;
    const notify = () => {
      for (const listener of listeners) listener({ directory: latest, saved: latestSaved });
    };
    notify();
    saving = saving.then(async () => {
      if (latest) latestSaved = await save(latest);
      notify();
    });
    return saving;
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

  async function write(json: string): Promise<boolean> {
    const used = connect();
    try {
      await (await used).write(json);
      return true;
    } catch {
      await disconnect(used);
      return false;
    }
  }

  async function save(directory: StoredDirectory): Promise<boolean> {
    const json = JSON.stringify(directory);
    if ((await write(json)) || (await write(json))) return true;
    try {
      // One check can be wrong (a failed read of the first page looks like a wrong key).
      if (!(await deps.isFileUnreadable()) || !(await deps.isFileUnreadable())) return false;
      await deps.deleteFile();
    } catch {
      return false;
    }
    return write(json);
  }

  /** The saved list (or the newer one still in memory), without the network. Never deletes anything. */
  async function read(): Promise<ReadResult> {
    await load();
    return { directory: latest, saved: latestSaved };
  }

  async function load(): Promise<void> {
    if (latest) return;
    const used = connect();
    try {
      const json = await (await used).read();
      const stored = json === null ? null : parseStoredDirectory(json);
      // A refresh may have finished meanwhile: its list is newer.
      latest ??= stored;
    } catch {
      await disconnect(used);
    }
  }

  async function doCheckRemovals(): Promise<RefreshFailure | null> {
    await load();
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
    const next = applyRemovals(latest, answer);
    if (next !== latest) await keep(next);
    return null;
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
      directory: latest,
      updated: false,
      saved: latestSaved,
      failure,
    });
    // No answer at all: the download would only wait for the same time-out again.
    if ((await checkRemovals()) === 'offline') return failed('offline');
    if (deps.elapsed() < limitedUntil) return failed('limited');
    let answer: unknown;
    try {
      answer = await deps.fetchSnapshot(latest?.version ?? null);
    } catch (error) {
      const reason = error instanceof SnapshotError ? error.reason : 'server';
      if (reason === 'limited') limitedUntil = deps.elapsed() + LIMITED_PAUSE_MS;
      return failed(reason);
    }
    const next = applySnapshot(latest, answer, Date.now());
    if (!next) {
      const safer = latest && applySnapshotRemovals(latest, answer);
      if (safer && safer !== latest) await keep(safer);
      return failed('server');
    }
    // Saved even when unchanged: it stores the new date, and a list that could not be saved before.
    await keep(next);
    return { directory: latest, updated: true, saved: latestSaved, failure: null };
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
