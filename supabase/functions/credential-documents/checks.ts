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

/**
 * Unscanned files are accepted only on a local stack (plain http) that asks for it explicitly. A hosted project
 * always uses https, so this answers false there whatever its secrets say.
 */
export function maySkipScan(supabaseUrl: string, flag: string | undefined): boolean {
  return supabaseUrl.startsWith('http://') && flag === 'true';
}
