import type { ContentItem } from '@jorapha/domain';

/*
 * Approved health recordings in the phone app (Step 5.5, OFF-009). A recording is downloaded only when the person asks
 * (its size is shown first), checked against the approved SHA-256 before it can be played, and kept on this phone only
 * while its item may still be shown. Anything else is deleted.
 */

const EXTENSIONS: Record<string, readonly string[]> = {
  audio: ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav'],
  video: ['mp4', 'webm', 'm4v'],
};

/**
 * The file name on this phone: the item id and its approved checksum, so another version (another checksum) is never
 * played from an old file. Null when the item is not a recording the app can keep.
 */
export function mediaFileName(item: ContentItem): string | null {
  if (item.kind === 'text' || !item.path || !item.sha256) return null;
  const ext = item.path.split('.').pop()?.toLowerCase() ?? '';
  if (!EXTENSIONS[item.kind]?.includes(ext)) return null;
  if (!/^[0-9a-f-]{36}$/.test(item.id)) return null;
  return `${item.id}-${item.sha256}.${ext}`;
}

/** The files on this phone that belong to no recording that may be shown now: deleted. */
export function filesToDelete(onPhone: readonly string[], shown: readonly ContentItem[]): string[] {
  const keep = new Set(shown.map(mediaFileName).filter((n): n is string => n !== null));
  return onPhone.filter((name) => !keep.has(name));
}

/**
 * Erasures at sign-out, counted: a download that started before one must not keep its file after it (it would come
 * back after the folders were deleted).
 */
export function createEraseGuard() {
  let erasures = 0;
  return {
    /** Taken when a download starts. */
    stamp: () => erasures,
    /** False once an erasure happened since that stamp: the download is dropped. */
    stillValid: (stamp: number) => stamp === erasures,
    erased: () => {
      erasures += 1;
    },
  };
}

/** Megabytes with one decimal, never "0.0" for a real file. */
export function megabytes(bytes: number | null): string | null {
  if (bytes === null || !(bytes > 0)) return null;
  return Math.max(0.1, Math.round(bytes / 100_000) / 10).toFixed(1);
}

/** A download is never left half-finished for this long; older files in the incoming folder were cut off (app closed). */
export const INCOMING_MAX_AGE_MS = 60 * 60_000;

/**
 * Incoming files to delete: those started more than INCOMING_MAX_AGE_MS ago (the name ends in ".<start time in ms>"),
 * or dated in the future, or with no readable time. A download in progress is younger and is left alone.
 */
export function staleIncoming(names: readonly string[], now: number): string[] {
  return names.filter((name) => {
    const started = Number(/\.(\d{10,})$/.exec(name)?.[1] ?? NaN);
    if (!Number.isFinite(started)) return true;
    const age = now - started;
    return age > INCOMING_MAX_AGE_MS || age < -5 * 60_000;
  });
}
