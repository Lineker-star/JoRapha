import { isExpired, RETENTION_DAYS } from '@jorapha/sync';

/*
 * The offline copy of the signed-in person's own record (Step 4.2, sync rule "patient = own record + dependants with
 * authority"): what the record screen last read online, kept in its own encrypted database on this phone, read-only.
 * Rules, without native modules so they are unit-tested:
 * - a copy belongs to one account; another account never sees it;
 * - it is shown with the date it was read and is never presented as current;
 * - it expires after RETENTION_DAYS.patientRecordCopy days and is deleted at sign-out.
 */

export interface RecordCopy<T> {
  data: T;
  savedAt: Date;
}

interface Stored {
  v: 1;
  userId: string;
  savedAt: string;
  data: unknown;
}

export function encodeCopy(userId: string, data: unknown, now: Date): string {
  const stored: Stored = { v: 1, userId, savedAt: now.toISOString(), data };
  return JSON.stringify(stored);
}

/** The copy for this account, or null when it belongs to someone else, is damaged or has expired. */
export function decodeCopy<T>(
  json: string | null,
  userId: string,
  now: Date,
): RecordCopy<T> | null {
  if (!json) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const stored = parsed as Partial<Stored>;
  if (stored.v !== 1 || stored.userId !== userId || typeof stored.savedAt !== 'string') return null;
  const savedAt = new Date(stored.savedAt);
  if (Number.isNaN(savedAt.getTime()) || savedAt.getTime() > now.getTime() + 5 * 60_000)
    return null;
  if (isExpired(savedAt, RETENTION_DAYS.patientRecordCopy, now)) return null;
  return { data: stored.data as T, savedAt };
}
