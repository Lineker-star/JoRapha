import { type DB, open } from '@op-engineering/op-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import {
  createDirectoryCache,
  isUnreadableError,
  provesDamage,
  SnapshotError,
} from './directoryCache';
import { publicClient, removalsClient } from './publicClient';

/**
 * Native side of the offline directory copy (Step 2.4): public reference data only, in its own SQLCipher database.
 * If encryption is not active, nothing is stored. When to save, retry or start over: directoryCache.ts.
 */
const KEY = 'jorapha.directory.key';
const FILE = 'jorapha-directory.sqlite';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/**
 * 256 random bits, only on this phone. A missing key gets a new one: the old file then cannot be read, and is
 * replaced only when a new list is ready. Errors that SecureStore reports never change the key. On Android it can
 * also answer "no key" by itself (and forget the value); that cannot be told apart from a lost key.
 */
async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY, options);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY, key, options);
  return key;
}

async function firstValue(db: DB, sql: string): Promise<unknown> {
  const { rows } = await db.execute(sql);
  return rows[0] ? Object.values(rows[0])[0] : undefined;
}

/** SQLCipher is in this build AND active on this connection. Never store unencrypted (OFF-007). */
async function requireEncryption(db: DB): Promise<void> {
  const version = await firstValue(db, 'PRAGMA cipher_version');
  const status = await firstValue(db, 'PRAGMA cipher_status');
  if (!version || String(status) !== '1') throw new Error('SQLCipher is not active');
}

/** status 0: no answer arrived at all. */
function requestFailed(code: string, status: number): SnapshotError {
  const limited = code === 'PT429' || status === 429;
  return new SnapshotError(limited ? 'limited' : status === 0 ? 'offline' : 'server');
}

const cache = createDirectoryCache({
  async open() {
    const db = open({ name: FILE, encryptionKey: await databaseKey() });
    try {
      await requireEncryption(db);
      await db.execute(
        'CREATE TABLE IF NOT EXISTS directory (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)',
      );
      await db.execute(
        'CREATE TABLE IF NOT EXISTS removals (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)',
      );
      await requireEncryption(db); // a key error can appear only after the first real read
    } catch (error) {
      db.close();
      throw error;
    }
    return {
      async read() {
        const text = (value: unknown) => (typeof value === 'string' ? value : null);
        const list = await db.execute('SELECT json FROM directory WHERE id = 1');
        const removals = await db.execute('SELECT json FROM removals WHERE id = 1');
        return { list: text(list.rows[0]?.json), removals: text(removals.rows[0]?.json) };
      },
      // One statement: a crash leaves either the old or the new list, never a mix.
      async write(json) {
        await db.execute('INSERT OR REPLACE INTO directory (id, json) VALUES (1, ?)', [json]);
      },
      async writeRemovals(json) {
        await db.execute('INSERT OR REPLACE INTO removals (id, json) VALUES (1, ?)', [json]);
      },
      close: () => db.close(),
    };
  },

  async isFileUnreadable() {
    // A fresh connection each time, closed at the end: the cache asks twice before it deletes anything.
    const db = open({ name: FILE, encryptionKey: await databaseKey() });
    try {
      await requireEncryption(db);
      await db.execute('SELECT count(*) FROM sqlite_master');
      const { rows } = await db.execute('PRAGMA cipher_integrity_check');
      return provesDamage(rows);
    } catch (error) {
      return isUnreadableError(error);
    } finally {
      db.close();
    }
  },

  // Opening does not read the pages, so this also works for a file that this key cannot read.
  async deleteFile() {
    open({ name: FILE, encryptionKey: await databaseKey() }).delete();
  },

  async fetchSnapshot(knownVersion) {
    const { data, error, status } = await publicClient
      .schema('api')
      .rpc('directory_snapshot', { known_version: knownVersion });
    if (error) throw requestFailed(error.code, status);
    return data as unknown;
  },

  async fetchRemovals() {
    const { data, error, status } = await removalsClient.schema('api').rpc('directory_removals');
    if (error) throw requestFailed(error.code, status);
    return data as unknown;
  },

  elapsed: () => performance.now(),
});

export const readDirectory = cache.read;
export const refreshDirectory = cache.refresh;
export const checkDirectoryRemovals = cache.checkRemovals;
export const subscribeToDirectory = cache.subscribe;
