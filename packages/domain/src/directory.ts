import { z } from 'zod';

/**
 * Facility directory (Step 2.4): the snapshot format, offline search and location rules shared by web and mobile.
 */
export const DIRECTORY_SCHEMA = 1;

export const FACILITY_TYPES = [
  'hospital',
  'health_centre',
  'clinic',
  'laboratory',
  'pharmacy',
] as const;
export type FacilityType = (typeof FACILITY_TYPES)[number];

/** Service categories people can filter by (provider.healthcare_service.category). */
export const SERVICE_TYPES = [
  'general_consultation',
  'maternity',
  'vaccination',
  'laboratory',
  'pharmacy',
  'other',
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

/** Town centres (real coordinates), so nobody has to share a location to search. */
export const TOWNS = [
  { id: 'bertoua', lat: 4.58, lng: 13.68 },
  { id: 'batouri', lat: 4.43, lng: 14.37 },
  { id: 'abong_mbang', lat: 3.98, lng: 13.17 },
] as const;
export type TownId = (typeof TOWNS)[number]['id'];

/** Who or what the details or hours come from (RULE-08). */
export const SOURCES = ['facility_declaration', 'phone_call', 'site_visit'] as const;

export const SEARCH_RADIUS_KM = 50;
/** Searches return one more than this, so the screen can say that there are others. */
export const MAX_RESULTS = 50;

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];

const timestamp = z.iso.datetime({ offset: true });
const hoursSchema = z.partialRecord(z.enum(DAYS), z.string().min(1).max(50).nullable());
export type Hours = z.infer<typeof hoursSchema>;

const facilityFields = {
  id: z.guid(),
  name: z.string().min(1),
  facility_type: z.enum(FACILITY_TYPES),
  services: z.array(z.string()),
  address: z.string().nullable(),
  town: z.string().nullable(),
  region: z.string().nullable(),
  // Hours in an unknown format are shown as "unavailable", never guessed and never as "not given".
  hours: z.union([hoursSchema, z.null(), z.literal('unavailable')]).catch('unavailable'),
  hours_updated_at: timestamp.nullable(),
  hours_source: z.enum(SOURCES).nullable(),
  phone: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/)
    .nullable(),
  last_verified_at: timestamp,
  last_verified_source: z.enum(SOURCES),
};

const facilitySchema = z.object({
  ...facilityFields,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type Facility = z.infer<typeof facilitySchema>;

/** One row of api.nearby_facilities (web). */
export const nearbyFacilitySchema = z.object({
  ...facilityFields,
  distance_km: z.number().min(0),
  // Since 0027, for the map. Optional: an older answer without them still lists the facility.
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
/** What a list needs: both the web search and the phone's offline search produce it. */
export type ListedFacility = z.infer<typeof nearbyFacilitySchema>;

/** The answer of api.nearby_facilities. "unavailable" = suddenly empty and not confirmed: never "none found". */
export const searchAnswerSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), facilities: z.array(nearbyFacilitySchema) }),
  z.object({ status: z.literal('unavailable') }),
]);

const versionSchema = z.string().regex(/^[0-9a-f]{32}$/);

/**
 * Places removed for safety (api.directory_removals, and part of every snapshot). Separate from the list, so they
 * also apply while updates are paused. Each one hides every copy of the place that was checked before removed_at.
 * While active, it hides every copy.
 */
const removalsSchema = z.object({
  places: z.array(z.object({ id: z.guid(), removed_at: timestamp, active: z.boolean() })),
});
export type DirectoryRemovals = z.infer<typeof removalsSchema>;

const snapshotSchema = z
  .object({
    schema: z.literal(DIRECTORY_SCHEMA),
    version: versionSchema,
    generated_at: timestamp,
    count: z.number().int().min(0),
    server_time: timestamp,
    updates_paused: z.boolean(),
    removals: removalsSchema,
    unchanged: z.literal(false),
    facilities: z.array(facilitySchema),
  })
  // A shortened or duplicated list must never replace a good copy.
  .refine(
    (s) =>
      s.facilities.length === s.count &&
      new Set(s.facilities.map((f) => f.id)).size === s.facilities.length,
  );

const unchangedSchema = z.object({
  schema: z.literal(DIRECTORY_SCHEMA),
  version: versionSchema,
  generated_at: timestamp,
  server_time: timestamp,
  updates_paused: z.boolean(),
  removals: removalsSchema,
  unchanged: z.literal(true),
});

/** The copy kept on the phone. */
const storedSchema = z.object({
  version: versionSchema,
  /** When the server last checked this version against its data. It does not move while updates are paused. */
  confirmedAt: timestamp,
  /** Server time of the last accepted answer, and the phone's clock at that moment: together they give the real
   * time later, even if the phone's clock is wrong. Never shown as the date of the list. */
  serverTime: timestamp,
  receivedAt: z.number(),
  /** JoRapha had stopped updating the list at the last accepted answer. */
  updatesPaused: z.boolean(),
  removals: removalsSchema,
  facilities: z.array(facilitySchema),
});
export type StoredDirectory = z.infer<typeof storedSchema>;

export function parseStoredDirectory(json: string): StoredDirectory | null {
  try {
    const parsed = storedSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * For each place, the latest removal wins. For the same removal, its restore wins. Each removal is dated later than
 * the one before, so the result is the same in any order: late answers, incomplete answers and a restored database
 * never lose a removal. Nothing is ever forgotten: only an explicit restore shows a place again.
 */
function mergeRemovals(...lists: DirectoryRemovals[]): DirectoryRemovals {
  const places = new Map<string, DirectoryRemovals['places'][number]>();
  for (const next of lists.flatMap((l) => l.places)) {
    const known = places.get(next.id);
    const difference = known ? Date.parse(next.removed_at) - Date.parse(known.removed_at) : 1;
    if (difference > 0 || (difference === 0 && !next.active)) places.set(next.id, next);
  }
  return { places: [...places.values()].sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

/** Whether an answer is a valid list of removals. Anything else means that the check failed. */
export function isRemovals(answer: unknown): boolean {
  return removalsSchema.safeParse(answer).success;
}

/** The removals saved on their own (smaller than the list, so they can be saved when it cannot). */
export function parseStoredRemovals(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

/**
 * Applies only the removals, and nothing else: no date, no pause and no place changes. Takes the answer of
 * api.directory_removals. Returns the same copy when the answer is not valid or changes nothing.
 */
export function applyRemovals(current: StoredDirectory, answer: unknown): StoredDirectory {
  const parsed = removalsSchema.safeParse(answer);
  if (!parsed.success) return current;
  const removals = mergeRemovals(current.removals, parsed.data);
  return JSON.stringify(removals) === JSON.stringify(current.removals)
    ? current
    : { ...current, removals };
}

/** The same for a snapshot whose list was refused (too old, or not valid): its removals still count. */
export function applySnapshotRemovals(current: StoredDirectory, answer: unknown): StoredDirectory {
  const parsed = z.object({ removals: z.unknown() }).safeParse(answer);
  return parsed.success ? applyRemovals(current, parsed.data.removals) : current;
}

/**
 * Applies a server answer to the stored copy. Returns the copy to keep, or null when the answer is incomplete,
 * invalid, about another version or OLDER than the copy (a late answer): the caller then keeps what it has, with its
 * old date. A valid empty list is accepted, so withdrawn facilities do not stay listed.
 * The server publishes a sudden empty list only after a platform admin has confirmed it.
 */
export function applySnapshot(
  current: StoredDirectory | null,
  answer: unknown,
  nowMs: number,
): StoredDirectory | null {
  const isOlder = (date: string) =>
    current !== null && Date.parse(date) < Date.parse(current.confirmedAt);
  const full = snapshotSchema.safeParse(answer);
  if (full.success) {
    if (isOlder(full.data.generated_at)) return null;
    const { version, generated_at, server_time, updates_paused, removals, facilities } = full.data;
    return {
      version,
      confirmedAt: generated_at,
      serverTime: server_time,
      receivedAt: nowMs,
      updatesPaused: updates_paused,
      removals: current ? mergeRemovals(current.removals, removals) : mergeRemovals(removals),
      facilities,
    };
  }
  const same = unchangedSchema.safeParse(answer);
  if (
    same.success &&
    current &&
    same.data.version === current.version &&
    !isOlder(same.data.generated_at)
  ) {
    return {
      ...current,
      confirmedAt: same.data.generated_at,
      serverTime: same.data.server_time,
      receivedAt: nowMs,
      updatesPaused: same.data.updates_paused,
      removals: mergeRemovals(current.removals, same.data.removals),
    };
  }
  return null;
}

/** Age limits (owner decisions, 2026-12-01). The 180-day limit is also in private.directory_entries. */
export const STALE_AFTER_DAYS = 14;
export const HIDE_AFTER_DAYS = 60;
export const PLACE_MAX_AGE_DAYS = 180;
export const HOURS_MAX_AGE_DAYS = 90;

const ageInDays = (date: string, nowMs: number) => (nowMs - Date.parse(date)) / 86_400_000;

/**
 * The real time, as far as the phone can know it offline: the server's time at the last answer, plus the time that
 * has passed on the phone since then. A clock that was already wrong does not matter. A clock changed since then
 * cannot be measured; moving it back never makes the list look newer than at the last answer.
 */
export function referenceTime(directory: StoredDirectory, nowMs: number): number {
  return Date.parse(directory.serverTime) + Math.max(0, nowMs - directory.receivedAt);
}

/**
 * Old list, or a list whose age is not known: the clock was moved back since the last answer, or the server dated
 * the list in the future by mistake.
 */
export function isStale(directory: StoredDirectory, nowMs: number): boolean {
  const age = ageInDays(directory.confirmedAt, referenceTime(directory, nowMs));
  return nowMs < directory.receivedAt - 60_000 || !(age > -1 && age < STALE_AFTER_DAYS);
}

/** Too old to show any place. */
export function isTooOld(directory: StoredDirectory, nowMs: number): boolean {
  return !(ageInDays(directory.confirmedAt, referenceTime(directory, nowMs)) < HIDE_AFTER_DAYS);
}

/** The hours must be marked as out of date. */
export function hoursAreOld(updatedAt: string, nowMs: number): boolean {
  return !(ageInDays(updatedAt, nowMs) < HOURS_MAX_AGE_DAYS);
}

/** The places that were not removed for safety. Compares two server dates, so the phone's clock does not matter. */
export function withoutRemoved(directory: StoredDirectory): Facility[] {
  const removals = new Map(directory.removals.places.map((p) => [p.id, p]));
  return directory.facilities.filter((f) => {
    const removal = removals.get(f.id);
    return (
      !removal ||
      (!removal.active && Date.parse(f.last_verified_at) > Date.parse(removal.removed_at))
    );
  });
}

/** The places that may be shown: places get too old while the phone is offline, not only on the server. */
export function usableFacilities(directory: StoredDirectory, nowMs: number): Facility[] {
  if (isTooOld(directory, nowMs)) return [];
  const reference = referenceTime(directory, nowMs);
  return withoutRemoved(directory).filter(
    (f) => ageInDays(f.last_verified_at, reference) < PLACE_MAX_AGE_DAYS,
  );
}

export interface Position {
  lat: number;
  lng: number;
}

/** About 1 km: enough to sort facilities, and not a home address. */
export function coarse({ lat, lng }: Position): Position {
  return { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100 };
}

/** Worse than this (or unknown), a position would give a wrong list or a false "none found". */
export const MAX_ACCURACY_METRES = 10_000;

/** Possible error, in km, of a starting point rounded to about 1 km (a town centre). */
export const ROUNDING_ERROR_KM = 1;

/** A starting point and how wrong it can be. */
export interface Start extends Position {
  errorKm: number;
}

/** The rounded position with its possible error, or null when it is too inaccurate to use. */
export function usablePosition(fix: Position & { accuracy: number | null }): Start | null {
  return fix.accuracy !== null && fix.accuracy >= 0 && fix.accuracy <= MAX_ACCURACY_METRES
    ? { ...coarse(fix), errorKm: Math.ceil(fix.accuracy / 1000) + ROUNDING_ERROR_KM }
    : null;
}

export type DistanceLabel =
  { kind: 'under'; km: number } | { kind: 'about'; km: number; error: number };

/**
 * What can honestly be said about a distance: "less than N km" when the possible error is at least as large as the
 * distance, otherwise "about N km, give or take the error".
 */
export function distanceLabel(km: number, errorKm: number): DistanceLabel {
  return km <= errorKm
    ? { kind: 'under', km: Math.floor(km + errorKm) + 1 }
    : { kind: 'about', km: Math.round(km), error: errorKm };
}

export function distanceKm(a: Position, b: Position): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Offline search, with the same rules as api.nearby_facilities: the position never leaves the phone. */
export function nearestFacilities(
  facilities: readonly Facility[],
  position: Position,
  service: ServiceType | null,
  radiusKm = SEARCH_RADIUS_KM,
): ListedFacility[] {
  const here = coarse(position);
  return facilities
    .filter((f) => service === null || f.services.includes(service))
    .map(({ lat, lng, ...facility }) => ({ ...facility, km: distanceKm(here, { lat, lng }) }))
    .filter((f) => f.km <= radiusKm)
    .sort((a, b) => a.km - b.km || a.name.localeCompare(b.name))
    .slice(0, MAX_RESULTS + 1)
    .map(({ km, ...facility }) => ({ ...facility, distance_km: Math.round(km * 10) / 10 }));
}
