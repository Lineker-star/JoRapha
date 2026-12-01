import { describe, expect, it } from 'vitest';

import {
  applySnapshot,
  coarse,
  distanceKm,
  distanceLabel,
  type Facility,
  HIDE_AFTER_DAYS,
  HOURS_MAX_AGE_DAYS,
  hoursAreOld,
  isStale,
  isTooOld,
  nearestFacilities,
  parseStoredDirectory,
  PLACE_MAX_AGE_DAYS,
  STALE_AFTER_DAYS,
  type StoredDirectory,
  TOWNS,
  usableFacilities,
  usablePosition,
} from './directory';

const V1 = 'a'.repeat(32);
const V2 = 'b'.repeat(32);

function facility(n: number, overrides: Partial<Facility> = {}): Facility {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name: `Test Facility ${n} (synthetic)`,
    facility_type: 'health_centre',
    services: ['general_consultation'],
    address: null,
    town: 'Bertoua',
    region: 'Est',
    hours: { mon: '08:00-16:00', sun: null },
    hours_updated_at: '2026-11-01T08:00:00+00:00',
    hours_source: 'phone_call',
    phone: '+237000000001',
    last_verified_at: '2026-11-01T08:00:00+00:00',
    last_verified_source: 'site_visit',
    lat: 4.58,
    lng: 13.68,
    ...overrides,
  };
}

function answer(facilities: unknown[], overrides: object = {}) {
  return {
    schema: 1,
    version: V1,
    generated_at: '2026-11-30T10:00:00.123456+00:00',
    count: facilities.length,
    unchanged: false,
    facilities,
    ...overrides,
  };
}

const stored: StoredDirectory = {
  version: V1,
  generatedAt: '2026-11-20T10:00:00+00:00',
  confirmedAt: '2026-11-20T10:00:00+00:00',
  facilities: [facility(1)],
};

describe('applying a snapshot', () => {
  it('replaces the copy with a complete, valid list', () => {
    const next = applySnapshot(stored, answer([facility(1), facility(2)], { version: V2 }));
    expect(next?.version).toBe(V2);
    expect(next?.facilities).toHaveLength(2);
    expect(next?.confirmedAt).toBe('2026-11-30T10:00:00.123456+00:00');
  });

  it('keeps the list and moves only the confirmed date when nothing changed', () => {
    const next = applySnapshot(stored, answer([], { unchanged: true, facilities: null, count: 1 }));
    expect(next).toEqual({ ...stored, confirmedAt: '2026-11-30T10:00:00.123456+00:00' });
  });

  it.each([
    ['a shortened list', answer([facility(1)], { count: 2 })],
    ['a duplicated facility', answer([facility(1), facility(1)])],
    ['an invalid facility', answer([{ ...facility(1), lat: 200 }])],
    ['a facility without its check date', answer([{ ...facility(1), last_verified_at: null }])],
    [
      'a facility without a source for its check',
      answer([{ ...facility(1), last_verified_source: null }]),
    ],
    [
      'an older list that arrives late',
      answer([facility(2)], { version: V2, generated_at: '2026-11-01T10:00:00+00:00' }),
    ],
    [
      'an older "unchanged" that arrives late',
      answer([], { unchanged: true, generated_at: '2026-11-01T10:00:00+00:00' }),
    ],
    ['a newer format', answer([facility(1)], { schema: 2 })],
    ['"unchanged" for another version', answer([], { unchanged: true, version: V2 })],
    ['an error page', '<html>'],
    ['nothing', null],
  ])('refuses %s, so the old copy stays with its old date', (_name, value) => {
    expect(applySnapshot(stored, value)).toBeNull();
  });

  it('never accepts "unchanged" without a copy', () => {
    expect(applySnapshot(null, answer([], { unchanged: true, facilities: null }))).toBeNull();
  });

  it('accepts a valid empty list, so withdrawn facilities disappear', () => {
    expect(applySnapshot(stored, answer([], { version: V2 }))?.facilities).toEqual([]);
  });

  it('compares real times, not text, across time zones', () => {
    // 11:30+02:00 is 09:30 UTC: earlier than the stored 10:00 UTC, although the text sorts later.
    const late = answer([], { version: V2, generated_at: '2026-11-20T11:30:00+02:00' });
    expect(applySnapshot(stored, late)).toBeNull();
  });

  it('shows hours in an unknown format as unavailable, also after being stored', () => {
    const next = applySnapshot(null, answer([{ ...facility(1), hours: 'always open' }]));
    expect(next?.facilities[0]?.hours).toBe('unavailable');
    expect(parseStoredDirectory(JSON.stringify(next))?.facilities[0]?.hours).toBe('unavailable');
  });
});

describe('stored copy', () => {
  it('reads back what was stored, and nothing else', () => {
    expect(parseStoredDirectory(JSON.stringify(stored))).toEqual(stored);
    expect(parseStoredDirectory('{"version":')).toBeNull();
    expect(parseStoredDirectory('{}')).toBeNull();
  });

  it('is stale when old, dated in the future or undated', () => {
    const now = Date.parse('2026-11-30T10:00:00Z');
    const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
    expect(isStale(daysAgo(1), now)).toBe(false);
    expect(isStale(daysAgo(STALE_AFTER_DAYS), now)).toBe(true);
    expect(isStale(daysAgo(-0.9), now)).toBe(false);
    expect(isStale(daysAgo(-1), now)).toBe(true);
    expect(isStale('not a date', now)).toBe(true);
  });
});

describe('age limits', () => {
  const now = Date.parse('2026-11-30T10:00:00Z');
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
  const copy = (confirmed: number, ...checked: number[]): StoredDirectory => ({
    version: V1,
    generatedAt: daysAgo(confirmed),
    confirmedAt: daysAgo(confirmed),
    facilities: checked.map((d, i) => facility(i + 1, { last_verified_at: daysAgo(d) })),
  });

  it('hides a saved list after 60 days', () => {
    expect(isTooOld(daysAgo(HIDE_AFTER_DAYS - 0.1), now)).toBe(false);
    expect(isTooOld(daysAgo(HIDE_AFTER_DAYS), now)).toBe(true);
    expect(isTooOld('not a date', now)).toBe(true);
    expect(usableFacilities(copy(HIDE_AFTER_DAYS - 0.1, 70), now)).toHaveLength(1);
    expect(usableFacilities(copy(HIDE_AFTER_DAYS, 70), now)).toEqual([]);
  });

  it('hides a place once its own check is 180 days old, also offline', () => {
    const directory = copy(30, PLACE_MAX_AGE_DAYS - 0.1, PLACE_MAX_AGE_DAYS);
    expect(usableFacilities(directory, now).map((f) => f.id)).toEqual([facility(1).id]);
  });

  it('does not hide places on a phone with a slow clock, nor keep old ones', () => {
    const directory = copy(0, 1, PLACE_MAX_AGE_DAYS);
    const slow = Date.parse('2020-01-01T00:00:00Z');
    expect(isStale(directory.confirmedAt, slow)).toBe(true);
    expect(usableFacilities(directory, slow).map((f) => f.id)).toEqual([facility(1).id]);
  });

  it('marks hours as out of date after 90 days', () => {
    expect(hoursAreOld(daysAgo(HOURS_MAX_AGE_DAYS - 0.1), now)).toBe(false);
    expect(hoursAreOld(daysAgo(HOURS_MAX_AGE_DAYS), now)).toBe(true);
    expect(hoursAreOld('not a date', now)).toBe(true);
  });
});

describe('offline search', () => {
  it('rounds the position to about 1 km', () => {
    expect(coarse({ lat: 4.577312, lng: 13.684567 })).toEqual({ lat: 4.58, lng: 13.68 });
  });

  it('refuses positions that are too inaccurate or of unknown accuracy', () => {
    const at = (accuracy: number | null) =>
      usablePosition({ lat: 4.577312, lng: 13.684567, accuracy });
    expect(at(3_000)).toEqual({ lat: 4.58, lng: 13.68, errorKm: 4 });
    expect(at(10_000)?.errorKm).toBe(11);
    expect(at(100_000)).toBeNull();
    expect(at(null)).toBeNull();
    expect(at(-1)).toBeNull();
  });

  it('never shows more precision than it has', () => {
    expect(distanceLabel(0, 1)).toEqual({ kind: 'under', km: 2 });
    expect(distanceLabel(7.4, 1)).toEqual({ kind: 'about', km: 7, error: 1 });
    // A position that can be 11 km off: never "less than 2 km" or an exact-looking "about 3 km".
    expect(distanceLabel(0.4, 11)).toEqual({ kind: 'under', km: 12 });
    expect(distanceLabel(3, 11)).toEqual({ kind: 'under', km: 15 });
    expect(distanceLabel(30, 11)).toEqual({ kind: 'about', km: 30, error: 11 });
  });

  it('returns one more than it shows, to say that there are others', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      facility(1, { id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }),
    );
    expect(nearestFacilities(many, TOWNS[0], null)).toHaveLength(51);
  });

  it('measures distances', () => {
    expect(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.2, 1);
    expect(distanceKm({ lat: 4.58, lng: 13.68 }, { lat: 4.58, lng: 13.68 })).toBe(0);
  });

  it('lists the nearest first, within the radius, for the chosen service', () => {
    const near = facility(1, { lat: 4.59, services: ['maternity'] });
    const here = facility(2);
    const other = facility(3, { lat: 9.3, lng: 13.4 });
    const ids = (service: 'maternity' | null) =>
      nearestFacilities([other, near, here], TOWNS[0], service).map((f) => f.id);
    expect(ids(null)).toEqual([here.id, near.id]);
    expect(ids('maternity')).toEqual([near.id]);
  });

  it('gives the distance and leaves the position out of the list', () => {
    const [first] = nearestFacilities([facility(1, { lat: 4.59 })], TOWNS[0], null);
    expect(first?.distance_km).toBe(1.1);
    expect(first).not.toHaveProperty('lat');
  });
});
