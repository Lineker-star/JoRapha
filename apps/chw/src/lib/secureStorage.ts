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
 * offline CHW is not signed out by a token refresh that was cut short.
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
async function deleteChunks(k: string, pointer: Pointer): Promise<void> {
  for (let i = 0; i < pointer.count; i++) {
    await SecureStore.deleteItemAsync(chunkKey(k, pointer.gen, i), options);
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
  async setItem(key: string, value: string): Promise<void> {
    const k = safeKey(key);
    const old = await readPointer(k);
    const gen: Pointer['gen'] = old?.gen === 'a' ? 'b' : 'a';
    const count = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < count; i++) {
      await SecureStore.setItemAsync(
        chunkKey(k, gen, i),
        value.slice(i * CHUNK, (i + 1) * CHUNK),
        options,
      );
    }
    await SecureStore.setItemAsync(`${k}.n`, `${count}@${gen}`, options);
    if (old) await deleteChunks(k, old);
  },
  async removeItem(key: string): Promise<void> {
    const k = safeKey(key);
    const pointer = await readPointer(k);
    if (pointer === null) return;
    // Chunks first: an interrupted removal leaves an unreadable value, never orphaned session text.
    await deleteChunks(k, pointer);
    await SecureStore.deleteItemAsync(`${k}.n`, options);
  },
};
