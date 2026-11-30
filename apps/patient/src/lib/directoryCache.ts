import { applySnapshot, parseStoredDirectory, type StoredDirectory } from '@jorapha/domain';

/**
 * Rules of the offline directory copy (Step 2.4), without any native module so they can be unit-tested. The wiring
 * to SQLCipher, the secure store and the network is in directoryStore.ts.
 *
 * - Only complete, valid answers that are not older than the current list are accepted (applySnapshot).
 * - One refresh at a time: a late, older answer can never replace a newer list.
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
}

export interface ReadResult {
  /** The list to show: the newest one we have. */
  directory: StoredDirectory | null;
  /** False when the latest update of that list could not be saved on this phone. */
  saved: boolean;
}

export interface RefreshResult extends ReadResult {
  /** True when the server answered and its answer was accepted. */
  updated: boolean;
}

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

  async function doRefresh(): Promise<RefreshResult> {
    await load();
    let next: StoredDirectory | null = null;
    try {
      next = applySnapshot(latest, await deps.fetchSnapshot(latest?.version ?? null));
    } catch {
      next = null;
    }
    if (!next) return { directory: latest, updated: false, saved: latestSaved };
    latest = next;
    // Saved even when unchanged: it stores the new date, and a list that could not be saved before.
    latestSaved = await save(next);
    return { directory: next, updated: true, saved: latestSaved };
  }

  /** Asks the server for a newer list. Callers that arrive during a refresh share it. */
  function refresh(): Promise<RefreshResult> {
    inFlight ??= doRefresh().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return { read, refresh };
}
