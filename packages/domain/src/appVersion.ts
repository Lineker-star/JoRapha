import { z } from 'zod';

/*
 * The lowest version of each phone app still supported (playbook 13.2, migration 0056, api.app_version_policy). An app
 * below it shows "Please update" and keeps what it has not sent yet: nothing is deleted because of the version.
 */

export const appVersionPolicySchema = z.object({
  app: z.enum(['patient', 'chw']),
  minimum_version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
  updated_at: z.string(),
});
export type AppVersionPolicy = z.infer<typeof appVersionPolicySchema>;

/** "1.2.3" -> [1, 2, 3]; anything else (a pre-release suffix is ignored) -> null. */
export function parseVersion(version: string | null | undefined): [number, number, number] | null {
  const match = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[-+].*)?$/.exec(version ?? '');
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/**
 * True only when both versions are readable and the app's is lower. An unreadable version never blocks anyone: the
 * check is there to ask for an update, not to lock people out of their own data.
 */
export function isBelowMinimum(
  current: string | null | undefined,
  minimum: string | null | undefined,
): boolean {
  const a = parseVersion(current);
  const b = parseVersion(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}
