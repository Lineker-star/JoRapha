import { open } from '@op-engineering/op-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { decodeCopy, encodeCopy, type RecordCopy } from './recordCopy';

/**
 * Native side of the offline record copy (recordCopy.ts): its own SQLCipher database and key, separate from the
 * public directory copy. If encryption is not active, nothing is stored or read (OFF-007). Errors never block the
 * screen: without a copy, the screen just says it is offline.
 */
const KEY = 'jorapha.recordcopy.key';
const FILE = 'jorapha-record.sqlite';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY, options);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY, key, options);
  return key;
}

async function withDatabase<T>(work: (db: ReturnType<typeof open>) => Promise<T>): Promise<T> {
  const db = open({ name: FILE, encryptionKey: await databaseKey() });
  try {
    const { rows } = await db.execute('PRAGMA cipher_status');
    if (String(rows[0] ? Object.values(rows[0])[0] : '') !== '1')
      throw new Error('SQLCipher is not active');
    await db.execute(
      'CREATE TABLE IF NOT EXISTS record_copy (user_id TEXT PRIMARY KEY, json TEXT NOT NULL)',
    );
    return await work(db);
  } finally {
    db.close();
  }
}

export async function saveRecordCopy(userId: string, data: unknown): Promise<void> {
  try {
    await withDatabase((db) =>
      db.execute('INSERT OR REPLACE INTO record_copy (user_id, json) VALUES (?, ?)', [
        userId,
        encodeCopy(userId, data, new Date()),
      ]),
    );
  } catch {
    // Best effort: the online record was shown; only the offline copy is missing.
  }
}

export async function readRecordCopy<T>(userId: string): Promise<RecordCopy<T> | null> {
  try {
    return await withDatabase(async (db) => {
      const { rows } = await db.execute('SELECT json FROM record_copy WHERE user_id = ?', [userId]);
      const json = typeof rows[0]?.json === 'string' ? rows[0].json : null;
      const copy = decodeCopy<T>(json, userId, new Date());
      // Expired or damaged: remove it now rather than keep personal data past its retention.
      if (json && !copy) await db.execute('DELETE FROM record_copy WHERE user_id = ?', [userId]);
      return copy;
    });
  } catch {
    return null;
  }
}

/** At sign-out: every account's copy is erased from this phone. */
export async function deleteRecordCopies(): Promise<void> {
  try {
    await withDatabase((db) => db.execute('DELETE FROM record_copy'));
  } catch {
    // Nothing readable to erase.
  }
}
