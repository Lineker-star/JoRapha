import { applySnapshot, parseStoredDirectory, type StoredDirectory } from '@jorapha/domain';
import { type DB, open } from '@op-engineering/op-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { supabase } from './supabase';

/**
 * Offline copy of the facility directory (Step 2.4): public reference data only, in its own SQLCipher database.
 * - If encryption is not active, nothing is stored.
 * - One row, replaced by one statement: a crash leaves either the old or the new list, never a mix.
 * - An incomplete or invalid answer is refused (applySnapshot), so the old list stays with its old date.
 * The copy can always be downloaded again, so a lost key or a damaged file only means starting over.
 */
const KEY = 'jorapha.directory.key';
const FILE = 'jorapha-directory.sqlite';
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY, options);
  if (existing) return existing;
  const bytes = await Crypto.getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY, key, options);
  return key;
}

async function connect(encryptionKey: string): Promise<DB> {
  const db = open({ name: FILE, encryptionKey });
  try {
    // SQLCipher answers this PRAGMA; plain SQLite returns nothing. Never store unencrypted (OFF-007).
    const cipher = await db.execute('PRAGMA cipher_version');
    if (!cipher.rows[0]?.cipher_version) throw new Error('SQLCipher is not active');
    await db.execute(
      'CREATE TABLE IF NOT EXISTS directory (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)',
    );
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

let database: Promise<DB> | null = null;

/** One shared connection; a failed opening is tried again next time. */
function openDatabase(): Promise<DB> {
  database ??= databaseKey()
    .then(connect)
    .catch((error: unknown) => {
      database = null;
      throw error;
    });
  return database;
}

/** The saved list, or null when there is none or it cannot be read. Needs no network. */
export async function readDirectory(): Promise<StoredDirectory | null> {
  try {
    const db = await openDatabase();
    const { rows } = await db.execute('SELECT json FROM directory WHERE id = 1');
    const json = rows[0]?.json;
    return typeof json === 'string' ? parseStoredDirectory(json) : null;
  } catch {
    return null;
  }
}

async function save(directory: StoredDirectory): Promise<boolean> {
  try {
    const db = await openDatabase();
    await db.execute('INSERT OR REPLACE INTO directory (id, json) VALUES (1, ?)', [
      JSON.stringify(directory),
    ]);
    return true;
  } catch {
    return false;
  }
}

export interface RefreshResult {
  directory: StoredDirectory;
  /** False when the list could not be saved: it is shown, but will not be there offline. */
  saved: boolean;
}

/** Asks the server for a newer list. Null when offline, on an error or on an invalid answer: keep what you have. */
export async function refreshDirectory(
  current: StoredDirectory | null,
): Promise<RefreshResult | null> {
  try {
    const { data, error } = await supabase
      .schema('api')
      .rpc('directory_snapshot', { known_version: current?.version ?? null });
    if (error) return null;
    const directory = applySnapshot(current, data);
    return directory ? { directory, saved: await save(directory) } : null;
  } catch {
    return null;
  }
}
