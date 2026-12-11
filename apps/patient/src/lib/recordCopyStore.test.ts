import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteRecordCopies, readRecordCopy, saveRecordCopy } from './recordCopyStore';

const state = vi.hoisted(() => ({
  key: null as string | null,
  fileKey: null as string | null,
  status: '1' as string | null,
  rows: new Map<string, string>(),
  deleted: 0,
}));

vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: (n: number) => Promise.resolve(new Uint8Array(n).fill(9)),
}));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: () => Promise.resolve(state.key),
  setItemAsync: (_n: string, value: string) => {
    state.key = value;
    return Promise.resolve();
  },
  deleteItemAsync: () => {
    state.key = null;
    return Promise.resolve();
  },
}));
vi.mock('@op-engineering/op-sqlite', () => ({
  open: ({ encryptionKey }: { encryptionKey: string }) => ({
    execute: (sql: string, params: unknown[] = []) => {
      if (sql === 'PRAGMA cipher_status') {
        return Promise.resolve({ rows: state.status ? [{ cipher_status: state.status }] : [] });
      }
      if (state.fileKey !== null && state.fileKey !== encryptionKey) {
        return Promise.reject(new Error('file is not a database'));
      }
      if (sql.startsWith('CREATE')) state.fileKey = encryptionKey;
      if (sql.startsWith('INSERT')) state.rows.set(String(params[0]), String(params[1]));
      if (sql.startsWith('SELECT')) {
        const json = state.rows.get(String(params[0]));
        return Promise.resolve({ rows: json ? [{ json }] : [] });
      }
      if (sql.startsWith('DELETE')) state.rows.delete(String(params[0]));
      return Promise.resolve({ rows: [] });
    },
    close: () => undefined,
    delete: () => {
      state.deleted++;
      state.fileKey = null;
      state.rows.clear();
    },
  }),
}));

const me = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  state.key = null;
  state.fileKey = null;
  state.status = '1';
  state.rows.clear();
  state.deleted = 0;
});

describe('offline record copy store', () => {
  it('saves and reads the copy of this account', async () => {
    await saveRecordCopy(me, { name: 'Test' });
    expect((await readRecordCopy<{ name: string }>(me))?.data).toEqual({ name: 'Test' });
  });

  it('stores nothing when encryption is not active', async () => {
    state.status = null;
    await saveRecordCopy(me, { name: 'Test' });
    expect(state.rows.size).toBe(0);
    expect(await readRecordCopy(me)).toBeNull();
  });

  it('erases the file and its key at sign-out, and drops a save that was still waiting', async () => {
    await saveRecordCopy(me, { name: 'Test' });
    const late = saveRecordCopy(me, { name: 'Late' });
    await deleteRecordCopies();
    await late;
    expect(state.key).toBeNull();
    expect(state.rows.size).toBe(0);
    expect(state.deleted).toBeGreaterThan(0);
  });

  it('starts a new file when the key no longer opens the old one', async () => {
    await saveRecordCopy(me, { name: 'Old' });
    state.key = 'f'.repeat(64); // keystore reset: a different key
    await saveRecordCopy(me, { name: 'New' });
    expect((await readRecordCopy<{ name: string }>(me))?.data).toEqual({ name: 'New' });
  });
});
