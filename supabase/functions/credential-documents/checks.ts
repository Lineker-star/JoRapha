// Pure checks of the credential-documents function (no imports, so Vitest can test them too:
// apps/web/src/lib/credentialing/documentChecks.test.ts).

export const MAX_BYTES = 10 * 1024 * 1024;

const SIGNATURES = [
  { mime: 'application/pdf', extension: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { mime: 'image/jpeg', extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
] as const;

const PATH = /^[0-9a-f-]{36}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png)$/;

/** Same rule as private.own_evidence_path, without the owner (the database checks that). */
export function isEvidencePath(value: unknown): value is string {
  return typeof value === 'string' && PATH.test(value);
}

/**
 * Real type of the file from its first bytes (the browser's claim is not trusted). Null when it is empty, too
 * large, not an accepted type, or different from the extension in its name.
 */
export function detectType(bytes: Uint8Array, path: string): string | null {
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
  const match = SIGNATURES.find((s) => s.bytes.every((b, i) => bytes[i] === b));
  return match && path.endsWith(`.${match.extension}`) ? match.mime : null;
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|kong|supabase_kong_[a-z0-9_-]+)$/;

/**
 * Unscanned files are accepted only by the Supabase CLI's local stack (plain http, a known local host) that asks
 * for it explicitly. A hosted project always uses https. Remove this before self-hosting: a self-hosted stack can
 * also be called "kong". When any scanner setting is present, a scan is required. The database gate must be open as well.
 */
export function maySkipScan(supabaseUrl: string, flag: string | undefined): boolean {
  if (flag !== 'true') return false;
  try {
    const url = new URL(supabaseUrl);
    return url.protocol === 'http:' && LOCAL_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * True only for Storage's own "this object does not exist" answer (HTTP 404, or 400 carrying statusCode 404 on
 * older servers). Network errors (ENOTFOUND), a missing bucket or an unknown tenant are temporary or set-up problems.
 */
export function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown };
  const answered404 = e.status === 404 || (e.status === 400 && String(e.statusCode) === '404');
  const aboutObject =
    e.code === 'NoSuchKey' ||
    (typeof e.message === 'string' && /^object not found/i.test(e.message));
  return answered404 && aboutObject;
}
