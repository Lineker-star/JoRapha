import { open } from '@op-engineering/op-sqlite';
import { PowerSyncDatabase } from '@powersync/react-native';
import { NativeModules } from 'react-native';

import { type KeyFormat, rekeyToRawStatement, sqlcipherKey } from '../lib/dbKey';
import {
  forgetDeviceId,
  forgetLegacyDeviceId,
  getDatabaseKey,
  getDatabaseOwner,
  markDatabaseCreated,
  setDatabaseOwner,
} from '../lib/deviceIdentity';
import { ownershipDecision } from '../lib/storedSession';
import { AppSchema } from './schema';

const DB_FILENAME = 'jorapha-chw.sqlite';

let instance: PowerSyncDatabase | null = null;
/** The purge in progress, if any (see purgeDatabase); never rejects. */
let purging: Promise<void> = Promise.resolve();
let cipherVersion: string | null = null;

export class EncryptionInactiveError extends Error {}

/** Same file location PowerSync's op-sqlite adapter uses (it may point at a legacy path on Android). */
function databaseLocation(): string | undefined {
  const helper = NativeModules.NativePowerSyncHelper as
    { resolveDefaultDatabaseLocation?: (name: string) => string | null } | undefined;
  return helper?.resolveDefaultDatabaseLocation?.(DB_FILENAME) ?? undefined;
}

/** True when this key opens the database file (an absent file is created, which is fine for a new install). */
function opensWith(key: string, location: string | undefined): boolean {
  try {
    const db = open({ name: DB_FILENAME, ...(location ? { location } : {}), encryptionKey: key });
    try {
      db.executeSync('SELECT count(*) FROM sqlite_master');
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/**
 * Decides how the key is handed to SQLCipher by probing the file itself, never by trusting a stored marker, so a
 * crash at any point of the one-time switch heals at the next launch (security review, 2026-11-27):
 *  1. the raw key opens it (new install, or already switched): raw;
 *  2. the legacy passphrase opens it: switch once to the raw key on a single connection (WAL checkpointed,
 *     journal DELETE; PowerSync turns WAL back on), then confirm the raw key opens it;
 *     if the switch fails, keep the passphrase form (slower start, nothing lost);
 *  3. neither opens it: the key does not match the file; refuse to run (encryption error screen).
 * Runs before PowerSync opens any connection. Logs carry the error type only, never key material.
 */
function resolveKeyFormat(hexKey: string): KeyFormat {
  const location = databaseLocation();
  if (opensWith(sqlcipherKey(hexKey, 'raw'), location)) return 'raw';
  if (!opensWith(sqlcipherKey(hexKey, 'passphrase'), location)) {
    throw new EncryptionInactiveError('database key does not open the local database');
  }
  try {
    const legacy = open({
      name: DB_FILENAME,
      ...(location ? { location } : {}),
      encryptionKey: sqlcipherKey(hexKey, 'passphrase'),
    });
    try {
      legacy.executeSync('PRAGMA wal_checkpoint(TRUNCATE)');
      const mode = legacy.executeSync('PRAGMA journal_mode = DELETE').rows[0] as
        { journal_mode?: string } | undefined;
      // Re-key only outside WAL (offline-sync review): if the switch did not take, keep the passphrase form.
      if (String(mode?.journal_mode).toLowerCase() !== 'delete') {
        console.warn('[startup] re-key skipped: journal mode is not DELETE');
        return 'passphrase';
      }
      legacy.executeSync(rekeyToRawStatement(hexKey));
    } finally {
      legacy.close();
    }
  } catch (error) {
    console.warn(
      '[startup] re-key failed, keeping passphrase key:',
      error instanceof Error ? error.name : 'unknown',
    );
    return opensWith(sqlcipherKey(hexKey, 'raw'), location) ? 'raw' : 'passphrase';
  }
  if (opensWith(sqlcipherKey(hexKey, 'raw'), location)) {
    console.warn('[startup] database re-keyed to raw key');
    return 'raw';
  }
  return 'passphrase';
}

/** Opens the SQLCipher-encrypted PowerSync database (key from the secure store) and proves it is encrypted. */
export async function openDatabase(): Promise<PowerSyncDatabase> {
  if (instance) return instance;
  const hexKey = await getDatabaseKey();
  const format = resolveKeyFormat(hexKey);
  const db = new PowerSyncDatabase({
    schema: AppSchema,
    database: {
      dbFilename: DB_FILENAME,
      sqliteOptions: { encryptionKey: sqlcipherKey(hexKey, format) },
    },
  });
  await db.init();
  // SQLCipher answers PRAGMA cipher_version; plain SQLite returns nothing. Never run unencrypted (OFF-007).
  const row = await db.getOptional<{ cipher_version: string }>('PRAGMA cipher_version');
  if (!row?.cipher_version) {
    await db.close();
    throw new EncryptionInactiveError('SQLCipher is not active');
  }
  cipherVersion = row.cipher_version;
  await markDatabaseCreated();
  instance = db;
  return db;
}

export function getCipherVersion(): string | null {
  return cipherVersion;
}

/**
 * Count of local writes not yet accepted by the server (PowerSync upload queue) plus conflicting changes kept on
 * this phone: both block sign-out and a hand-over wipe, so a CHW's values are never erased silently.
 */
export async function pendingUploads(db: PowerSyncDatabase): Promise<number> {
  const row = await db.get<{ n: number }>(
    'SELECT (SELECT count(*) FROM ps_crud) + (SELECT count(*) FROM sync_conflict_copy) AS n',
  );
  return row.n;
}

/** Conflict copies are kept at most 30 days (minimum sensitive data on the phone), then removed. */
export const CONFLICT_COPY_DAYS = 30;
export async function expireConflictCopies(
  db: PowerSyncDatabase,
  now: Date = new Date(),
): Promise<void> {
  const cutoff = new Date(now.getTime() - CONFLICT_COPY_DAYS * 86_400_000).toISOString();
  await db.execute('DELETE FROM sync_conflict_copy WHERE created_at < ?', [cutoff]);
  // The local log of visits (what this CHW recorded) follows the same 30-day limit.
  await db.execute('DELETE FROM visit_log WHERE created_at < ?', [cutoff]);
  await db.execute(
    'DELETE FROM visit_sync_status WHERE id NOT IN (SELECT id FROM visit_log) AND updated_at < ?',
    [cutoff],
  );
  // Status rows of households no longer on this phone: a synced one is gone from the download set and is removed
  // now; a rejected one stays listed for the same 30 days. Rows still in the upload queue are never touched.
  await db.execute(
    `DELETE FROM household_sync_status
      WHERE id NOT IN (SELECT id FROM households)
        AND id NOT IN (SELECT json_extract(data, '$.id') FROM ps_crud WHERE json_extract(data, '$.id') IS NOT NULL)
        AND (state = 'synced' OR updated_at < ?)`,
    [cutoff],
  );
}

/**
 * Binds the local database to one CHW before anything is shown or synced (offline-sync review, 2026-11-27): a
 * different CHW never sees the previous CHW's households, and the previous CHW's unsent writes are never uploaded
 * with the new CHW's token. Returns false when the phone must be handed back (unsent records of another CHW).
 */
export async function ensureOwner(db: PowerSyncDatabase, userId: string): Promise<boolean> {
  // A purge still running (revocation, sign-out) finishes first: its device id must not be read and reused.
  await purging;
  const decision = ownershipDecision(await getDatabaseOwner(), userId, await pendingUploads(db));
  if (decision === 'blocked') return false;
  await expireConflictCopies(db);
  if (decision === 'wipe-then-claim') await db.disconnectAndClear();
  // A new owner (or the first one recorded on an older install) never adopts the phone-wide id of older installs.
  if (decision !== 'use') await forgetLegacyDeviceId();
  if (decision !== 'use') await setDatabaseOwner(userId);
  return true;
}

/**
 * Device revoked, or sign-out with an empty queue: disconnect and erase every local row (OFF-007). After a
 * revocation (once the session is gone) that CHW's device id is dropped too, since the server keeps it revoked.
 * A plain sign-out keeps it: the same CHW signing in again reuses their registration.
 */
export function purgeDatabase({
  forgetDeviceOf,
  openIfClosed = false,
  stillApplies,
}: {
  forgetDeviceOf: string | null;
  /** Signed out when the revocation was learnt (0058): the database is not open, so open it to erase it. */
  openIfClosed?: boolean;
  /**
   * Checked in the purge chain, right before erasing: an answer that arrived late (another CHW signed in meanwhile and
   * owns the database now) must not erase their data. When false, only the revoked device id is forgotten.
   */
  stillApplies?: () => Promise<boolean>;
}): Promise<void> {
  const run = purging.then(async () => {
    if (stillApplies && !(await stillApplies().catch(() => false))) {
      if (forgetDeviceOf) await forgetDeviceId(forgetDeviceOf);
      return;
    }
    if (!instance && openIfClosed) await openDatabase().catch(() => undefined);
    if (instance) await instance.disconnectAndClear();
    if (forgetDeviceOf) await forgetDeviceId(forgetDeviceOf);
  });
  purging = run.catch(() => undefined);
  return run;
}
