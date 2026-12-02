import { beforeEach, describe, expect, it, vi } from 'vitest';

// The native wiring with fake modules: PRAGMA handling, key handling and the proof that a file is unreadable.
// It cannot prove real encryption, crash safety or native error codes: those need a phone.
type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  key: null as string | null,
  keyError: null as Error | null,
  json: null as string | null,
  fileKey: null as string | null,
  version: '4.19.0' as string | null,
  status: '1' as string | null,
  integrity: [] as Record<string, unknown>[],
  writeError: null as Error | null,
  statements: [] as string[],
  answer: null as object | null,
  removalCalls: [] as string[],
  removalsAnswer: { data: { places: [] } as unknown, error: null as object | null, status: 200 },
  removalsJson: null as string | null,
  closed: 0,
  opened: 0,
  deleted: 0,
}));

vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: (n: number) => Promise.resolve(new Uint8Array(n).fill(7)),
}));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: () =>
    state.keyError ? Promise.reject(state.keyError) : Promise.resolve(state.key),
  setItemAsync: (_name: string, value: string) => {
    state.key = value;
    return Promise.resolve();
  },
}));
vi.mock('@op-engineering/op-sqlite', () => ({
  open: ({ encryptionKey }: { encryptionKey: string }) => {
    state.opened++;
    const unreadable = () => state.fileKey !== null && state.fileKey !== encryptionKey;
    return {
      execute: (sql: string, params?: unknown[]): Promise<{ rows: Row[] }> => {
        state.statements.push(sql);
        const rows = (list: Row[]) => Promise.resolve({ rows: list });
        if (sql === 'PRAGMA cipher_version') {
          return rows(state.version === null ? [] : [{ cipher_version: state.version }]);
        }
        if (sql === 'PRAGMA cipher_status') {
          return rows(state.status === null ? [] : [{ cipher_status: state.status }]);
        }
        if (unreadable()) return Promise.reject(new Error('[op-sqlite] file is not a database'));
        if (sql === 'PRAGMA cipher_integrity_check') return rows(state.integrity);
        if (sql.startsWith('CREATE')) state.fileKey = encryptionKey;
        if (sql.includes('removals WHERE')) {
          return rows(state.removalsJson ? [{ json: state.removalsJson }] : []);
        }
        if (sql.includes('INTO removals')) {
          state.removalsJson = String(params?.[0]);
          return rows([]);
        }
        if (sql.startsWith('SELECT json')) return rows(state.json ? [{ json: state.json }] : []);
        if (sql.startsWith('INSERT')) {
          if (state.writeError) return Promise.reject(state.writeError);
          state.json = String(params?.[0]);
        }
        return rows([]);
      },
      close: () => {
        state.closed++;
      },
      delete: () => {
        state.deleted++;
        state.json = null;
        state.fileKey = null;
        state.integrity = [];
        state.writeError = null;
      },
    };
  },
}));
vi.mock('./publicClient', () => ({
  removalsClient: {
    schema: () => ({
      rpc: (name: string) => {
        state.removalCalls.push(name);
        return Promise.resolve(state.removalsAnswer);
      },
    }),
  },
  publicClient: {
    schema: () => ({
      rpc: () =>
        Promise.resolve(
          state.answer ?? {
            data: {
              schema: 1,
              version: '1'.repeat(32),
              generated_at: '2026-11-01T10:00:00.000Z',
              server_time: '2026-11-01T10:01:00.000Z',
              updates_paused: false,
              removals: { places: [] },
              count: 0,
              unchanged: false,
              facilities: [],
            },
            error: null,
            status: 200,
          },
        ),
    }),
  },
}));

async function store() {
  vi.resetModules();
  return import('./directoryStore');
}

beforeEach(() => {
  Object.assign(state, {
    key: null,
    keyError: null,
    json: null,
    fileKey: null,
    version: '4.19.0',
    status: '1',
    integrity: [],
    writeError: null,
    statements: [],
    answer: null,
    removalCalls: [],
    removalsAnswer: { data: { places: [] }, error: null, status: 200 },
    removalsJson: null,
    closed: 0,
    opened: 0,
    deleted: 0,
  });
});

describe('safety removals', () => {
  const places = [
    {
      id: '00000000-0000-4000-8000-000000000001',
      removed_at: '2026-11-02T10:00:00.000Z',
      active: true,
    },
  ];

  it('are asked for with the right function and saved in their own row', async () => {
    const first = await store();
    await first.refreshDirectory();
    await vi.waitFor(() => expect(state.removalCalls.length).toBeGreaterThan(0));
    state.removalsAnswer = { data: { places }, error: null, status: 200 };
    expect(await first.checkDirectoryRemovals()).toBeNull();
    expect(new Set(state.removalCalls)).toEqual(new Set(['directory_removals']));
    expect(JSON.parse(state.removalsJson ?? '')).toEqual({ places });
    expect(state.json).not.toContain('"active":true');
    // After a restart, the two rows are combined.
    expect((await (await store()).readDirectory()).directory?.removals).toEqual({ places });
  });

  it.each([
    ['limited', { data: null, error: { code: 'PT429' }, status: 429 }],
    ['offline', { data: null, error: { code: '' }, status: 0 }],
    ['server', { data: null, error: { code: '' }, status: 500 }],
    ['server', { data: '<html>', error: null, status: 200 }],
  ])('report %s: %j', async (failure, answer) => {
    const opened = await store();
    await opened.refreshDirectory();
    await vi.waitFor(() => expect(state.removalCalls.length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    state.removalsAnswer = answer;
    expect(await opened.checkDirectoryRemovals()).toBe(failure);
    expect((await opened.readDirectory()).removalsFailed).toBe(true);
  });
});

describe('why a download failed', () => {
  it.each([
    ['limited', { data: null, error: { code: 'PT429' }, status: 429 }],
    ['limited', { data: null, error: { code: '' }, status: 429 }],
    ['offline', { data: null, error: { code: '' }, status: 0 }],
    ['server', { data: null, error: { code: '55000' }, status: 500 }],
  ])('%s: %j', async (failure, answer) => {
    state.answer = answer;
    expect(await (await store()).refreshDirectory()).toMatchObject({ updated: false, failure });
  });
});

describe('encryption', () => {
  it('saves with a 256-bit key once encryption is proven', async () => {
    const result = await (await store()).refreshDirectory();
    expect(result).toMatchObject({ updated: true, saved: true });
    expect(state.key).toMatch(/^[0-9a-f]{64}$/);
    expect(state.statements.indexOf('PRAGMA cipher_status')).toBeLessThan(
      state.statements.findIndex((s) => s.startsWith('CREATE')),
    );
  });

  it.each([
    ['SQLCipher is not in the build', { version: null, status: null }],
    ['the cipher is not active', { status: '0' }],
    ['the status is unknown', { status: null }],
  ])('creates and stores nothing when %s', async (_name, broken) => {
    Object.assign(state, broken);
    const result = await (await store()).refreshDirectory();
    expect(result).toMatchObject({ updated: true, saved: false });
    expect(state.json).toBeNull();
    expect(state.statements.some((s) => /^(CREATE|INSERT)/.test(s))).toBe(false);
    expect(state.deleted).toBe(0);
  });
});

describe('recovery', () => {
  it('replaces a file whose key is lost', async () => {
    Object.assign(state, { fileKey: 'lost', json: 'unreadable' });
    const result = await (await store()).refreshDirectory();
    expect(result).toMatchObject({ saved: true });
    expect(state.deleted).toBe(1);
    expect(state.json).toContain('"version"');
  });

  it.each(['HMAC verification failed for page 4', 'HMAC verification failed (OOM) for page 4'])(
    'replaces a file with a damaged page (%s)',
    async (text) => {
      Object.assign(state, {
        integrity: [{ cipher_integrity_check: text }],
        writeError: new Error('out of memory'),
      });
      const result = await (await store()).refreshDirectory();
      expect(result).toMatchObject({ saved: true });
      expect(state.deleted).toBe(1);
    },
  );

  it('keeps the file when pages could not be read, and closes every connection', async () => {
    Object.assign(state, {
      integrity: [{ cipher_integrity_check: 'error reading 4096 bytes from file page 4' }],
      writeError: new Error('disk I/O error'),
    });
    const result = await (await store()).refreshDirectory();
    expect(result).toMatchObject({ updated: true, saved: false });
    expect(state.deleted).toBe(0);
    expect(state.closed).toBe(state.opened);
  });

  it('never changes the key or deletes the file after a key store error', async () => {
    const key = 'a'.repeat(64);
    Object.assign(state, { key, fileKey: key, json: 'old', keyError: new Error('locked') });
    const result = await (await store()).refreshDirectory();
    expect(result).toMatchObject({ updated: true, saved: false });
    expect(state).toMatchObject({ key, json: 'old', deleted: 0 });
  });
});
