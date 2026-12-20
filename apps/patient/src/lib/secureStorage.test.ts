import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let failAfter = Infinity;
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
  getItemAsync: (k: string) => Promise.resolve(store.get(k) ?? null),
  setItemAsync: (k: string, v: string) => {
    if (failAfter-- <= 0) return Promise.reject(new Error('killed'));
    store.set(k, v);
    return Promise.resolve();
  },
  deleteItemAsync: (k: string) => {
    store.delete(k);
    return Promise.resolve();
  },
}));

const { parsePointer, secureStorage } = await import('./secureStorage');

beforeEach(() => {
  store.clear();
  failAfter = Infinity;
});

describe('secureStorage', () => {
  it('round-trips a value larger than one chunk and leaves no old chunks', async () => {
    await secureStorage.setItem('s', 'x'.repeat(4000));
    await secureStorage.setItem('s', 'y'.repeat(2000));
    expect(await secureStorage.getItem('s')).toBe('y'.repeat(2000));
    expect([...store.keys()].sort()).toEqual(['s.b0', 's.b1', 's.n']);
  });

  it('keeps the old value when a save is cut short', async () => {
    await secureStorage.setItem('s', 'old');
    failAfter = 1; // the first new chunk is written, then the app is killed
    await expect(secureStorage.setItem('s', 'n'.repeat(4000))).rejects.toThrow('killed');
    expect(await secureStorage.getItem('s')).toBe('old');
  });

  it('reads a value saved before generations existed', async () => {
    store.set('s.n', '2');
    store.set('s.0', 'ab');
    store.set('s.1', 'cd');
    expect(await secureStorage.getItem('s')).toBe('abcd');
    await secureStorage.setItem('s', 'new');
    expect(await secureStorage.getItem('s')).toBe('new');
    expect(store.has('s.0')).toBe(false);
  });

  it('removes every chunk', async () => {
    await secureStorage.setItem('s', 'z'.repeat(3000));
    await secureStorage.removeItem('s');
    expect(store.size).toBe(0);
    expect(await secureStorage.getItem('s')).toBeNull();
  });

  it('does not mix two overlapping saves', async () => {
    await Promise.all([
      secureStorage.setItem('s', 'p'.repeat(4000)),
      secureStorage.setItem('s', 'q'.repeat(4000)),
    ]);
    expect(await secureStorage.getItem('s')).toBe('q'.repeat(4000));
  });

  it('removes chunks a crash left beyond the current count', async () => {
    await secureStorage.setItem('s', 'x'.repeat(5000)); // generation a, 3 chunks
    await secureStorage.setItem('s', 'y'); // generation b
    store.set('s.a5', 'orphan'); // left by an earlier crash
    store.set('s.a6', 'orphan');
    await secureStorage.setItem('s', 'z'); // generation a again, 1 chunk
    expect([...store.keys()].sort()).toEqual(['s.a0', 's.n']);
  });

  it('a sign-out after a crash leaves nothing behind', async () => {
    await secureStorage.setItem('s', 'x'.repeat(4000));
    store.set('s.b0', 'half-written'); // killed after writing a new chunk, before the switch
    store.set('s.3', 'old format');
    await secureStorage.removeItem('s');
    expect(store.size).toBe(0);
  });

  it('rejects a malformed pointer', () => {
    expect(parsePointer('x')).toBeNull();
    expect(parsePointer('2@c')).toBeNull();
    expect(parsePointer('2@b')).toEqual({ count: 2, gen: 'b' });
  });
});
