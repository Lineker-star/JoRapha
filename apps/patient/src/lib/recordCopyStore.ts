import { open } from '@op-engineering/op-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { decodeCopy, encodeCopy, type RecordCopy } from './recordCopy';

/**
 * Native side of the offline record copy (recordCopy.ts): its own SQLCipher database and key, separate from the
 * public directory copy.
 * - Fails closed: if encryption is not active, nothing is stored or read (OFF-007).
 * - One queue: saves, reads and erasure run one after the other, and a save that was started before an erasure is
 *   dropped, so a copy never outlives sign-out.
 * - Erasure deletes the file AND its key: even pages left on disk can no longer be read.
 * - A key that no longer opens the file (for example after an Android keystore reset) means the old copy is gone:
 *   the file is deleted and started again.
 * Errors never block the screen: without a copy, the screen just says it is offline.
 */
const KEY = 'jorapha.recordcopy.key';
const FILE = 'jorapha-record.sqlite';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

let queue: Promise<unknown> = Promise.resolve();
/** Raised by every erasure; a save started under an older value is dropped. */
let erasures = 0;

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY, options);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY, key, options);
  return key;
}

class EncryptionInactiveError extends Error {}

async function openReady(key: string) {
  const db = open({ name: FILE, encryptionKey: key });
  try {
    const { rows } = await db.execute('PRAGMA cipher_status');
    if (String(rows[0] ? Object.values(rows[0])[0] : '') !== '1') {
      throw new EncryptionInactiveError('SQLCipher is not active');
    }
    await db.execute(
      'CREATE TABLE IF NOT EXISTS record_copy (user_id TEXT PRIMARY KEY, json TEXT NOT NULL)',
    );
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

async function withDatabase<T>(
  work: (db: Awaited<ReturnType<typeof openReady>>) => Promise<T>,
): Promise<T> {
  const key = await databaseKey();
  let db;
  try {
    db = await openReady(key);
  } catch (error) {
    if (error instanceof EncryptionInactiveError) throw error;
    // The key cannot read this file: the copy is lost anyway. Start a new empty file.
    open({ name: FILE, encryptionKey: key }).delete();
    db = await openReady(key);
  }
  try {
    return await work(db);
  } finally {
    db.close();
  }
}

export function saveRecordCopy(userId: string, data: unknown): Promise<void> {
  const startedUnder = erasures;
  return enqueue(async () => {
    if (startedUnder !== erasures) return; // signed out meanwhile
    await withDatabase((db) =>
      db.execute('INSERT OR REPLACE INTO record_copy (user_id, json) VALUES (?, ?)', [
        userId,
        encodeCopy(userId, data, new Date()),
      ]),
    );
  }).catch(() => undefined); // best effort: the online record was shown; only the offline copy is missing
}

export function readRecordCopy<T>(userId: string): Promise<RecordCopy<T> | null> {
  return enqueue(() =>
    withDatabase(async (db) => {
      const { rows } = await db.execute('SELECT json FROM record_copy WHERE user_id = ?', [userId]);
      const json = typeof rows[0]?.json === 'string' ? rows[0].json : null;
      const copy = decodeCopy<T>(json, userId, new Date());
      // Expired or damaged: remove it now rather than keep personal data past its retention.
      if (json && !copy) await db.execute('DELETE FROM record_copy WHERE user_id = ?', [userId]);
      return copy;
    }),
  ).catch(() => null);
}

/** At sign-out (tapped or from the server): the file and its key are erased from this phone. */
export function deleteRecordCopies(): Promise<void> {
  erasures += 1;
  return enqueue(async () => {
    const key = await SecureStore.getItemAsync(KEY, options).catch(() => null);
    if (key) {
      try {
        open({ name: FILE, encryptionKey: key }).delete();
      } catch {
        // The key removal below still makes the file unreadable.
      }
    }
    await SecureStore.deleteItemAsync(KEY, options);
  }).catch(() => undefined);
}
