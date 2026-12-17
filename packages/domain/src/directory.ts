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

/** The ten regions, as stored and shown in the directory; the pilot regions first. */
export const REGIONS = [
  'Est',
  'Adamaoua',
  'Nord',
  'Centre',
  'Extrême-Nord',
  'Littoral',
  'Nord-Ouest',
  'Ouest',
  'Sud',
  'Sud-Ouest',
] as const;
export type Region = (typeof REGIONS)[number];

/**
 * Town centres, so nobody has to share a location to search. Real positions from OpenStreetMap (ODbL), each checked to
 * be in its region: many villages share the name of a town elsewhere. In the order of REGIONS, main town first.
 */
export const TOWNS = [
  { id: 'bertoua', name: 'Bertoua', region: 'Est', lat: 4.58, lng: 13.68 },
  { id: 'abong_mbang', name: 'Abong-Mbang', region: 'Est', lat: 3.98, lng: 13.17 },
  { id: 'batouri', name: 'Batouri', region: 'Est', lat: 4.43, lng: 14.37 },
  { id: 'belabo', name: 'Bélabo', region: 'Est', lat: 4.92, lng: 13.29 },
  { id: 'betare_oya', name: 'Bétaré-Oya', region: 'Est', lat: 5.59, lng: 14.09 },
  { id: 'doume', name: 'Doumé', region: 'Est', lat: 4.24, lng: 13.45 },
  { id: 'garoua_boulai', name: 'Garoua-Boulaï', region: 'Est', lat: 5.89, lng: 14.55 },
  { id: 'lomie', name: 'Lomié', region: 'Est', lat: 3.16, lng: 13.62 },
  { id: 'moloundou', name: 'Moloundou', region: 'Est', lat: 2.04, lng: 15.22 },
  { id: 'yokadouma', name: 'Yokadouma', region: 'Est', lat: 3.52, lng: 15.05 },
  { id: 'ngaoundere', name: 'Ngaoundéré', region: 'Adamaoua', lat: 7.32, lng: 13.59 },
  { id: 'banyo', name: 'Banyo', region: 'Adamaoua', lat: 6.75, lng: 11.81 },
  { id: 'djohong', name: 'Djohong', region: 'Adamaoua', lat: 6.84, lng: 14.69 },
  { id: 'meiganga', name: 'Meiganga', region: 'Adamaoua', lat: 6.52, lng: 14.29 },
  { id: 'tibati', name: 'Tibati', region: 'Adamaoua', lat: 6.47, lng: 12.63 },
  { id: 'tignere', name: 'Tignère', region: 'Adamaoua', lat: 7.37, lng: 12.65 },
  { id: 'garoua', name: 'Garoua', region: 'Nord', lat: 9.31, lng: 13.39 },
  { id: 'figuil', name: 'Figuil', region: 'Nord', lat: 9.76, lng: 13.96 },
  { id: 'guider', name: 'Guider', region: 'Nord', lat: 9.93, lng: 13.95 },
  { id: 'poli', name: 'Poli', region: 'Nord', lat: 8.48, lng: 13.24 },
  { id: 'tchollire', name: 'Tcholliré', region: 'Nord', lat: 8.4, lng: 14.17 },
  { id: 'touboro', name: 'Touboro', region: 'Nord', lat: 7.77, lng: 15.35 },
  { id: 'yaounde', name: 'Yaoundé', region: 'Centre', lat: 3.87, lng: 11.52 },
  { id: 'akonolinga', name: 'Akonolinga', region: 'Centre', lat: 3.77, lng: 12.24 },
  { id: 'bafia', name: 'Bafia', region: 'Centre', lat: 4.74, lng: 11.22 },
  { id: 'eseka', name: 'Eséka', region: 'Centre', lat: 3.64, lng: 10.77 },
  { id: 'mbalmayo', name: 'Mbalmayo', region: 'Centre', lat: 3.52, lng: 11.5 },
  { id: 'mfou', name: 'Mfou', region: 'Centre', lat: 3.72, lng: 11.64 },
  { id: 'monatele', name: 'Monatélé', region: 'Centre', lat: 4.26, lng: 11.2 },
  { id: 'nanga_eboko', name: 'Nanga Eboko', region: 'Centre', lat: 4.67, lng: 12.37 },
  { id: 'ntui', name: 'Ntui', region: 'Centre', lat: 4.45, lng: 11.63 },
  { id: 'obala', name: 'Obala', region: 'Centre', lat: 4.17, lng: 11.53 },
  { id: 'maroua', name: 'Maroua', region: 'Extrême-Nord', lat: 10.6, lng: 14.33 },
  { id: 'kaele', name: 'Kaélé', region: 'Extrême-Nord', lat: 10.11, lng: 14.45 },
  { id: 'kousseri', name: 'Kousséri', region: 'Extrême-Nord', lat: 12.08, lng: 15.02 },
  { id: 'mokolo', name: 'Mokolo', region: 'Extrême-Nord', lat: 10.74, lng: 13.8 },
  { id: 'mora', name: 'Mora', region: 'Extrême-Nord', lat: 11.05, lng: 14.13 },
  { id: 'yagoua', name: 'Yagoua', region: 'Extrême-Nord', lat: 10.34, lng: 15.23 },
  { id: 'douala', name: 'Douala', region: 'Littoral', lat: 4.04, lng: 9.71 },
  { id: 'edea', name: 'Edéa', region: 'Littoral', lat: 3.8, lng: 10.13 },
  { id: 'loum', name: 'Loum', region: 'Littoral', lat: 4.72, lng: 9.73 },
  { id: 'manjo', name: 'Manjo', region: 'Littoral', lat: 4.85, lng: 9.82 },
  { id: 'nkongsamba', name: 'Nkongsamba', region: 'Littoral', lat: 4.95, lng: 9.94 },
  { id: 'yabassi', name: 'Yabassi', region: 'Littoral', lat: 4.46, lng: 9.97 },
  { id: 'bamenda', name: 'Bamenda', region: 'Nord-Ouest', lat: 5.96, lng: 10.15 },
  { id: 'fundong', name: 'Fundong', region: 'Nord-Ouest', lat: 6.28, lng: 10.28 },
  { id: 'kumbo', name: 'Kumbo', region: 'Nord-Ouest', lat: 6.21, lng: 10.69 },
  { id: 'mbengwi', name: 'Mbengwi', region: 'Nord-Ouest', lat: 6, lng: 10.01 },
  { id: 'ndop', name: 'Ndop', region: 'Nord-Ouest', lat: 5.99, lng: 10.44 },
  { id: 'nkambe', name: 'Nkambé', region: 'Nord-Ouest', lat: 6.58, lng: 10.71 },
  { id: 'wum', name: 'Wum', region: 'Nord-Ouest', lat: 6.39, lng: 10.08 },
  { id: 'bafoussam', name: 'Bafoussam', region: 'Ouest', lat: 5.48, lng: 10.42 },
  { id: 'bafang', name: 'Bafang', region: 'Ouest', lat: 5.16, lng: 10.18 },
  { id: 'baham', name: 'Baham', region: 'Ouest', lat: 5.33, lng: 10.37 },
  { id: 'bangangte', name: 'Bangangté', region: 'Ouest', lat: 5.14, lng: 10.52 },
  { id: 'dschang', name: 'Dschang', region: 'Ouest', lat: 5.45, lng: 10.05 },
  { id: 'foumban', name: 'Foumban', region: 'Ouest', lat: 5.73, lng: 10.9 },
  { id: 'foumbot', name: 'Foumbot', region: 'Ouest', lat: 5.51, lng: 10.64 },
  { id: 'mbouda', name: 'Mbouda', region: 'Ouest', lat: 5.63, lng: 10.25 },
  { id: 'ebolowa', name: 'Ebolowa', region: 'Sud', lat: 2.92, lng: 11.15 },
  { id: 'ambam', name: 'Ambam', region: 'Sud', lat: 2.39, lng: 11.27 },
  { id: 'djoum', name: 'Djoum', region: 'Sud', lat: 2.67, lng: 12.68 },
  { id: 'kribi', name: 'Kribi', region: 'Sud', lat: 2.94, lng: 9.91 },
  { id: 'sangmelima', name: 'Sangmélima', region: 'Sud', lat: 2.94, lng: 11.98 },
  { id: 'buea', name: 'Buea', region: 'Sud-Ouest', lat: 4.16, lng: 9.23 },
  { id: 'kumba', name: 'Kumba', region: 'Sud-Ouest', lat: 4.64, lng: 9.44 },
  { id: 'limbe', name: 'Limbe', region: 'Sud-Ouest', lat: 4.01, lng: 9.21 },
  { id: 'mamfe', name: 'Mamfe', region: 'Sud-Ouest', lat: 5.75, lng: 9.32 },
  { id: 'tiko', name: 'Tiko', region: 'Sud-Ouest', lat: 4.08, lng: 9.37 },
] as const satisfies readonly {
  id: string;
  name: string;
  region: Region;
  lat: number;
  lng: number;
}[];
export type TownId = (typeof TOWNS)[number]['id'];

/** Who or what the details or hours come from (RULE-08). */
export const SOURCES = ['facility_declaration', 'phone_call', 'site_visit'] as const;

export const SEARCH_RADIUS_KM = 50;
/** Searches return one more than this, so the screen can say that there are others. */
export const MAX_RESULTS = 50;

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];

/** The day of the week in Cameroon (UTC+1 all year), whatever the device is set to. */
export const cameroonDay = (now: number): Day =>
  DAYS[(new Date(now + 3_600_000).getUTCDay() + 6) % 7] as Day;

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
    .map((facility) => ({ ...facility, km: distanceKm(here, facility) }))
    .filter((f) => f.km <= radiusKm)
    .sort((a, b) => a.km - b.km || a.name.localeCompare(b.name))
    .slice(0, MAX_RESULTS + 1)
    .map(({ km, ...facility }) => ({ ...facility, distance_km: Math.round(km * 10) / 10 }));
}
