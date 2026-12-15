import { DAYS, FACILITY_TYPES, SERVICE_TYPES, SOURCES } from '@jorapha/domain';
import type { Messages } from '@jorapha/i18n';
import { z } from 'zod';

export type Day = (typeof DAYS)[number];
export const DAY_MODES = ['open', 'allday', 'closed', 'unknown'] as const;
export type DayMode = (typeof DAY_MODES)[number];
export const CHANGE_FIELDS = ['phone', 'address', 'town', 'position', 'hours'] as const;
export const REFUSALS = ['not_reached', 'not_confirmed', 'incomplete', 'outdated'] as const;
export const CHECK_SOURCES = SOURCES;
export const ALL_DAY = '00:00-24:00';

/** How one day of the opening hours is shown in the form. mode '' = must be chosen (text we cannot read). */
export interface DayForm {
  mode: DayMode | '';
  from: string;
  to: string;
  from2: string;
  to2: string;
}

const PERIOD = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-4]):[0-5]\d$/;

/** A stored day: missing = not given, null = closed, or one or two periods. */
export function dayFromHours(hours: Record<string, string | null> | null, day: Day): DayForm {
  const blank = { from: '', to: '', from2: '', to2: '' };
  if (!hours || !Object.hasOwn(hours, day)) return { mode: 'unknown', ...blank };
  const value = hours[day];
  if (value === null || value === undefined) return { mode: 'closed', ...blank };
  if (value === ALL_DAY) return { mode: 'allday', ...blank };
  const periods = value.split(', ');
  if (periods.length > 2 || !periods.every((p) => PERIOD.test(p))) return { mode: '', ...blank };
  const [a, b] = periods.map((p) => p.split('-'));
  return {
    mode: 'open',
    from: a?.[0] ?? '',
    to: a?.[1] === '24:00' ? '00:00' : (a?.[1] ?? ''),
    from2: b?.[0] ?? '',
    to2: b?.[1] === '24:00' ? '00:00' : (b?.[1] ?? ''),
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A closing time of midnight is the end of the day. */
const period = (from: string, to: string): string | null =>
  TIME.test(from) && TIME.test(to) && from !== to
    ? `${from}-${to === '00:00' ? '24:00' : to}`
    : null;

/**
 * The hours typed in the form, as stored. null: no day given. 'incomplete': a day without a choice, or open
 * without valid times.
 */
export function hoursFromForm(
  get: (name: string) => string,
): Record<string, string | null> | null | 'incomplete' {
  const hours: Record<string, string | null> = {};
  for (const day of DAYS) {
    const mode = get(`${day}.mode`);
    if (mode === 'unknown') continue;
    if (mode === 'closed') hours[day] = null;
    else if (mode === 'allday') hours[day] = ALL_DAY;
    else if (mode === 'open') {
      const first = period(get(`${day}.from`), get(`${day}.to`));
      if (!first) return 'incomplete';
      const from2 = get(`${day}.from2`);
      const to2 = get(`${day}.to2`);
      if (!from2 && !to2) hours[day] = first;
      else {
        const second = period(from2, to2);
        if (!second) return 'incomplete';
        hours[day] = `${first}, ${second}`;
      }
    } else return 'incomplete';
  }
  return Object.keys(hours).length > 0 ? hours : null;
}

/** "6 50 00 01 11", "00237650000111" or "+237 650 000 111" become "+237650000111". */
export function normalPhone(input: string): string {
  const compact = input.replace(/[\s().-]/g, '');
  if (compact.startsWith('00')) return `+${compact.slice(2)}`;
  if (/^[26]\d{8}$/.test(compact)) return `+237${compact}`;
  return compact;
}

/** A check lasts 180 days (0022). The facility is reminded 30 days before it ends. */
export function checkState(
  expiresAt: string | null,
  nowMs = Date.now(),
): 'none' | 'ended' | 'soon' | 'ok' {
  if (!expiresAt) return 'none';
  const left = Date.parse(expiresAt) - nowMs;
  return left <= 0 ? 'ended' : left < 30 * 86_400_000 ? 'soon' : 'ok';
}

/** The facility's word alone is enough only to confirm, or for new hours, of an open place with a current check. */
export const declarationEnough = (
  c: { changes: readonly string[] },
  place: { status: string },
  checkedAt: string | null,
  nowMs = Date.now(),
) =>
  c.changes.every((x) => x === 'hours') &&
  place.status === 'active' &&
  checkedAt !== null &&
  nowMs - Date.parse(checkedAt) < 180 * 86_400_000;

/** The text of one day for reading. */
export function dayText(
  hours: Record<string, string | null> | null,
  day: Day,
  words: { closed: string; allDay: string; notGiven: string },
): string {
  if (!hours || !Object.hasOwn(hours, day)) return words.notGiven;
  const value = hours[day];
  if (value === null || value === undefined) return words.closed;
  return value === ALL_DAY ? words.allDay : value;
}

const timestamp = z.string();
const hoursSchema = z.record(z.string(), z.string().nullable()).nullable();

const profile = z.object({
  id: z.guid(),
  name: z.string(),
  organization: z.string(),
  kind: z.enum(FACILITY_TYPES).nullable().catch(null),
  address: z.string().nullable(),
  town: z.string().nullable(),
  region: z.string().nullable(),
  phone: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  hours: hoursSchema,
  hours_updated_at: timestamp.nullable(),
  hours_source: z.enum(SOURCES).nullable(),
  status: z.string(),
  services: z.array(z.enum(SERVICE_TYPES).catch('other')),
});
export type PlaceProfile = z.infer<typeof profile>;

const state = z.object({
  checked_at: timestamp.nullable(),
  check_source: z.enum(SOURCES).nullable(),
  check_expires_at: timestamp.nullable(),
  listed: z.boolean(),
  removed: z.boolean(),
});
export type PlaceState = z.infer<typeof state>;

const change = z.object({
  id: z.guid(),
  location_id: z.guid(),
  status: z.enum(['pending', 'approved', 'refused', 'withdrawn']),
  submitted_at: timestamp,
  changes: z.array(z.enum(CHANGE_FIELDS)),
  phone: z.string(),
  address: z.string(),
  town: z.string(),
  hours: hoursSchema,
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  decided_at: timestamp.nullable(),
  refusal: z.enum(REFUSALS).nullable(),
  check_source: z.enum(SOURCES).nullable(),
  submitted_by_me: z.boolean(),
  submitted_by_name: z.string().nullable(),
});
export type PlaceChange = z.infer<typeof change>;

export const facilityPlacesSchema = z.object({
  organization: z.object({
    id: z.guid(),
    name: z.string(),
    kind: z.string(),
    phone: z.string().nullable(),
    verification_status: z.string(),
    status: z.string(),
  }),
  places: z.array(
    profile.extend(state.shape).extend({
      version: z.string(),
      pending: change.nullable(),
      last_decision: change.nullable(),
    }),
  ),
});
export type FacilityPlaces = z.infer<typeof facilityPlacesSchema>;
export type FacilityPlace = FacilityPlaces['places'][number];

const staffChange = change.extend({
  before: profile,
  version: z.string(),
  state,
  stale: z.boolean(),
  own_facility: z.boolean(),
  moved_km: z.number().nullable(),
});
export type StaffChange = z.infer<typeof staffChange>;

export const queueSchema = z.object({
  total: z.number(),
  pending: z.array(staffChange),
  recent: z.array(
    z.object({
      id: z.guid(),
      status: z.enum(['approved', 'refused']),
      place: z.string(),
      organization: z.string(),
      decided_at: timestamp,
      refusal: z.enum(REFUSALS).nullable(),
      check_source: z.enum(SOURCES).nullable(),
      changes: z.array(z.enum(CHANGE_FIELDS)),
      decided_by_name: z.string().nullable(),
    }),
  ),
});
export type PlaceQueue = z.infer<typeof queueSchema>;

export type PlaceError = keyof Messages['places']['errors'];
const CODES: Readonly<Record<string, PlaceError>> = {
  NOT_ALLOWED: 'notAllowed',
  OWN_FACILITY: 'ownFacility',
  INVALID: 'invalid',
  HOURS_REQUIRED: 'hoursRequired',
  PLACE_CHANGED: 'placeChanged',
  ALREADY_PENDING: 'alreadyPending',
  TOO_MANY: 'tooMany',
  ID_EXISTS: 'alreadySent',
  NOT_PENDING: 'notPending',
  SOURCE_REQUIRED: 'sourceRequired',
  SOURCE_NOT_ENOUGH: 'sourceNotEnough',
  PLACE_REMOVED: 'placeRemoved',
  POSITION_CHECK_REQUIRED: 'positionCheck',
};
export function placeErrorKey(error: { code?: string; message?: string }): PlaceError {
  const known =
    error.message && Object.hasOwn(CODES, error.message) ? CODES[error.message] : undefined;
  return known ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}
