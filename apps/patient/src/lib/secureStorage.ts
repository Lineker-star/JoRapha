import * as SecureStore from 'expo-secure-store';

// Android Keystore-backed storage. SecureStore values should stay under ~2 KB, so larger values (the Supabase
// session) are split into chunks. Nothing sensitive is ever written to AsyncStorage (PRD OFF-007).
const CHUNK = 1800;
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

/**
 * The `.n` entry names the chunk count and generation ("3@a"); a value written before generations existed is a
 * bare count with chunks at `key.0`, `key.1`... A save writes the new chunks under the other generation, then
 * switches `.n`, then deletes the old chunks: a crash or reboot mid-save leaves the old value readable, so an
 * offline person is not signed out by a token refresh that was cut short, and kept booking requests are not lost.
 */
interface Pointer {
  count: number;
  gen: '' | 'a' | 'b';
}
export function parsePointer(raw: string | null): Pointer | null {
  if (raw === null) return null;
  const [count, gen = ''] = raw.split('@');
  const n = Number(count);
  if (!Number.isInteger(n) || n < 0 || (gen !== '' && gen !== 'a' && gen !== 'b')) return null;
  return { count: n, gen: gen as Pointer['gen'] };
}
const chunkKey = (k: string, gen: Pointer['gen'], i: number) => `${k}.${gen}${i}`;

async function readPointer(k: string): Promise<Pointer | null> {
  return parsePointer(await SecureStore.getItemAsync(`${k}.n`, options));
}
/** One save or removal per key at a time: two overlapping saves would write into the same generation. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(k: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(k) ?? Promise.resolve()).then(job, job);
  queues.set(
    k,
    run.catch(() => undefined),
  );
  return run;
}

/** Upper bound of chunks a value may have had (the session is ~3); bounds the sweep below. */
const MAX_CHUNKS = 12;
const GENERATIONS: readonly Pointer['gen'][] = ['', 'a', 'b'];

/**
 * Deletes every chunk except the `keep` first ones of generation `gen` (pass keep 0 to delete all), including
 * those a crash left behind with gaps, so no fragment of a session survives a later save or a sign-out.
 */
async function sweep(k: string, gen: Pointer['gen'] | null, keep: number): Promise<void> {
  for (const g of GENERATIONS) {
    for (let i = g === gen ? keep : 0; i < MAX_CHUNKS; i++) {
      await SecureStore.deleteItemAsync(chunkKey(k, g, i), options);
    }
  }
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const k = safeKey(key);
    const pointer = await readPointer(k);
    if (pointer === null) return null;
    const parts: string[] = [];
    for (let i = 0; i < pointer.count; i++) {
      const part = await SecureStore.getItemAsync(chunkKey(k, pointer.gen, i), options);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  setItem(key: string, value: string): Promise<void> {
    const k = safeKey(key);
    return serial(k, () => save(k, value));
  },
  removeItem(key: string): Promise<void> {
    const k = safeKey(key);
    return serial(k, () => remove(k));
  },
};

async function save(k: string, value: string): Promise<void> {
  const old = await readPointer(k);
  const gen: Pointer['gen'] = old?.gen === 'a' ? 'b' : 'a';
  const count = Math.ceil(value.length / CHUNK);
  if (count > MAX_CHUNKS) throw new Error('secure storage value too large');
  for (let i = 0; i < count; i++) {
    await SecureStore.setItemAsync(
      chunkKey(k, gen, i),
      value.slice(i * CHUNK, (i + 1) * CHUNK),
      options,
    );
  }
  await SecureStore.setItemAsync(`${k}.n`, `${count}@${gen}`, options);
  await sweep(k, gen, count);
}

async function remove(k: string): Promise<void> {
  // Chunks first: an interrupted removal leaves an unreadable value, never orphaned session text.
  await sweep(k, null, 0);
  await SecureStore.deleteItemAsync(`${k}.n`, options);
}
