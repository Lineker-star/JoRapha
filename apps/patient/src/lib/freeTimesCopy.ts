import { parseSlots, type Slot } from '@jorapha/domain';

import type { People, Person } from './booking';

/*
 * Free times saved on the phone for when there is no connection (Step 3.1, decision 10): what the booking screen last
 * read online, with the people this account may book for. Kept in the account's encrypted copy database and erased at
 * sign-out (recordCopyStore.ts). Shown only with the date it was read and a warning that a time may be taken since;
 * a request made from it is answered by the database, which checks the slot, the price and the limits again.
 */

/** Saved times older than this are not offered. */
export const FREE_TIMES_DAYS = 7;
/** The database refuses a request less than 2 hours before the start (TOO_LATE): such times are not offered. */
const MIN_AHEAD_MS = 2 * 3_600_000;

/** Its own entry in the account's copy database, next to the record copy. */
export const freeTimesCopyId = (userId: string): string => `${userId}#free-times`;

export interface FreeTimes {
  slots: Slot[];
  people: People;
}

function isPerson(v: unknown): v is Person {
  if (!v || typeof v !== 'object') return false;
  const p = v as Partial<Person>;
  return (
    typeof p.patientId === 'string' &&
    (p.name === null || typeof p.name === 'string') &&
    typeof p.isSelf === 'boolean'
  );
}

/**
 * The saved times still worth offering, or null when the copy is too old, damaged or has nothing left. A person not
 * named in the copy can never be chosen from it.
 */
export function usableFreeTimes(data: unknown, savedAt: Date, now: Date): FreeTimes | null {
  if (now.getTime() - savedAt.getTime() > FREE_TIMES_DAYS * 86_400_000) return null;
  if (!data || typeof data !== 'object') return null;
  const stored = data as { slots?: unknown; people?: { people?: unknown; hidden?: unknown } };
  let slots: Slot[];
  try {
    slots = parseSlots(stored.slots);
  } catch {
    return null;
  }
  const list = stored.people?.people;
  if (!Array.isArray(list) || !list.every(isPerson)) return null;
  const left = slots.filter((s) => Date.parse(s.starts_at) - now.getTime() >= MIN_AHEAD_MS);
  if (left.length === 0) return null;
  return { slots: left, people: { people: list, hidden: stored.people?.hidden === true } };
}
