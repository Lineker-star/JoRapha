// Minimum supported app version (playbook 13.2, migration 0056). No imports: packages/sync tests this file directly.
// Keep APP_VERSION_HEADER in step with packages/sync/src/protocol.ts.

export const APP_VERSION_HEADER = 'x-jorapha-app-version';

export interface SentAppVersion {
  app: 'patient' | 'chw';
  version: [number, number, number];
}

/** "patient@1.2.3" or "chw@1.2.3" (a pre-release suffix is ignored); anything else -> null (then nothing is refused). */
export function readAppVersion(header: string | null): SentAppVersion | null {
  const m = /^(patient|chw)@(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[-+][\w.-]{0,40})?$/.exec(
    header?.trim() ?? '',
  );
  if (!m) return null;
  return {
    app: m[1] as SentAppVersion['app'],
    version: [Number(m[2]), Number(m[3]), Number(m[4])],
  };
}

/** True only when both versions are readable and the sent one is lower. */
export function isBelow(version: [number, number, number], minimum: unknown): boolean {
  const m = typeof minimum === 'string' ? /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(minimum) : null;
  if (!m) return false;
  const [a, b, c] = version;
  const [x, y, z] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return a !== x ? a < x : b !== y ? b < y : c < z;
}
