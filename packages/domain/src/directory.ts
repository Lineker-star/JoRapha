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
export const nearbyFacilitySchema = z.object({ ...facilityFields, distance_km: z.number().min(0) });
/** What a list needs: both the web search and the phone's offline search produce it. */
export type ListedFacility = z.infer<typeof nearbyFacilitySchema>;

const versionSchema = z.string().regex(/^[0-9a-f]{32}$/);

const snapshotSchema = z
  .object({
    schema: z.literal(DIRECTORY_SCHEMA),
    version: versionSchema,
    generated_at: timestamp,
    count: z.number().int().min(0),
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
  unchanged: z.literal(true),
});

/** The copy kept on the phone. */
const storedSchema = z.object({
  version: versionSchema,
  /** When the server produced this list. */
  generatedAt: timestamp,
  /** When the server last confirmed that this version was still current (server time, not the phone's clock). */
  confirmedAt: timestamp,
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
 * Applies a server answer to the stored copy. Returns the copy to keep, or null when the answer is incomplete,
 * invalid, about another version or OLDER than the copy (a late answer): the caller then keeps what it has, with its
 * old date. A valid empty list is accepted, so withdrawn facilities do not stay listed (owner decision pending).
 */
export function applySnapshot(
  current: StoredDirectory | null,
  answer: unknown,
): StoredDirectory | null {
  const isOlder = (date: string) =>
    current !== null && Date.parse(date) < Date.parse(current.confirmedAt);
  const full = snapshotSchema.safeParse(answer);
  if (full.success) {
    if (isOlder(full.data.generated_at)) return null;
    const { version, generated_at, facilities } = full.data;
    return { version, generatedAt: generated_at, confirmedAt: generated_at, facilities };
  }
  const same = unchangedSchema.safeParse(answer);
  if (
    same.success &&
    current &&
    same.data.version === current.version &&
    !isOlder(same.data.generated_at)
  ) {
    return { ...current, confirmedAt: same.data.generated_at };
  }
  return null;
}

export const STALE_AFTER_DAYS = 14;

/**
 * Old copy, or dated more than a day ahead of the phone's clock. A clock that is only slow cannot be detected
 * offline, so the date itself is always shown too. The limit is provisional (owner decision pending).
 */
export function isStale(confirmedAt: string, nowMs: number): boolean {
  const age = nowMs - Date.parse(confirmedAt);
  return !(age > -86_400_000 && age < STALE_AFTER_DAYS * 86_400_000);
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
