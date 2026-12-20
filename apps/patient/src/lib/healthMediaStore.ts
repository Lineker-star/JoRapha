import { type ContentItem, matchesChecksum } from '@jorapha/domain';
import { Directory, File, Paths } from 'expo-file-system';

import { createEraseGuard, filesToDelete, mediaFileName, staleIncoming } from './healthMedia';
import { supabase } from './supabase';

/** Kept files, in the app's own storage (not shared with other apps, not in the photo library). */
const folder = () => new Directory(Paths.document, 'health-media');
/** Downloads land here first and move into `folder` only once their checksum is right. */
const incoming = () => new Directory(Paths.cache, 'health-media-incoming');

const BUCKET = 'content-assets';
/** A signed address valid for 2 minutes: enough to start the download, useless if it leaks later. */
const SIGNED_SECONDS = 120;

export type MediaFailure = 'failed' | 'damaged';

const guard = createEraseGuard();
/** Names of the incoming files being downloaded now (see staleIncoming). */
const downloading = new Set<string>();

function ensure(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

/** The kept file for this recording, if it is on this phone. */
export function keptMedia(item: ContentItem): File | null {
  const name = mediaFileName(item);
  if (!name) return null;
  const file = new File(folder(), name);
  return file.exists ? file : null;
}

/**
 * Downloads the recording, checks it is exactly the approved file, then keeps it. A wrong file is deleted, never
 * played. Throws 'failed' (network, refused, withdrawn) or 'damaged' (wrong checksum).
 */
export async function downloadMedia(item: ContentItem): Promise<File> {
  const name = mediaFileName(item);
  if (!name || !item.path) throw new Error('failed' satisfies MediaFailure);
  const stamp = guard.stamp();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(item.path, SIGNED_SECONDS);
  if (error || !data?.signedUrl) throw new Error('failed' satisfies MediaFailure);
  ensure(incoming());
  const tempName = `${name}.${Date.now()}`;
  const temp = new File(incoming(), tempName);
  // Read once: after the move the File object points at the kept file.
  downloading.add(tempName);
  try {
    return await finishDownload(item, name, temp, data.signedUrl, stamp);
  } finally {
    downloading.delete(tempName);
  }
}

async function finishDownload(
  item: ContentItem,
  name: string,
  temp: File,
  url: string,
  stamp: number,
): Promise<File> {
  try {
    await File.downloadFileAsync(url, temp, { idempotent: true });
  } catch {
    if (temp.exists) temp.delete();
    throw new Error('failed' satisfies MediaFailure);
  }
  let digest = '';
  try {
    digest = await temp.digest('SHA-256');
  } catch {
    digest = '';
  }
  if (!matchesChecksum(item, digest)) {
    if (temp.exists) temp.delete();
    throw new Error('damaged' satisfies MediaFailure);
  }
  // Signed out while downloading: the file is not kept (the folders were already erased).
  if (!guard.stillValid(stamp)) {
    if (temp.exists) temp.delete();
    throw new Error('failed' satisfies MediaFailure);
  }
  ensure(folder());
  const kept = new File(folder(), name);
  if (kept.exists) kept.delete();
  temp.move(kept);
  return kept;
}

/** Deletes kept files of recordings that may no longer be shown (expired, withdrawn, replaced). Best effort. */
export function pruneMedia(shown: readonly ContentItem[]): void {
  try {
    const dir = folder();
    if (dir.exists) {
      const files = dir.list().filter((e): e is File => e instanceof File);
      const remove = new Set(
        filesToDelete(
          files.map((f) => f.name),
          shown,
        ),
      );
      for (const f of files) if (remove.has(f.name)) f.delete();
    }
  } catch {
    // Nothing kept is played without its checksum file name matching a shown item, so a leftover is harmless.
  }
  // Downloads cut off by the app closing leave a part-file behind: anything not being downloaded now goes.
  try {
    const dir = incoming();
    if (dir.exists) {
      const files = dir.list().filter((e): e is File => e instanceof File);
      const remove = new Set(
        staleIncoming(
          files.map((f) => f.name),
          downloading,
        ),
      );
      for (const f of files) if (remove.has(f.name)) f.delete();
    }
  } catch {
    // best effort; sign-out erases the folder anyway
  }
}

/** At sign-out: every kept recording goes, with the other copies. */
export function eraseMedia(): void {
  guard.erased();
  for (const dir of [folder(), incoming()]) {
    try {
      if (dir.exists) dir.delete();
    } catch {
      // best effort
    }
  }
}
