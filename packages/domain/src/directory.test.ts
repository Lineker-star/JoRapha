import { describe, expect, it } from 'vitest';

import {
  cameroonDay,
  applyRemovals,
  applySnapshot,
  applySnapshotRemovals,
  coarse,
  type DirectoryRemovals,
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
  referenceTime,
  searchAnswerSchema,
  STALE_AFTER_DAYS,
  type StoredDirectory,
  REGIONS,
  TOWNS,
  usableFacilities,
  usablePosition,
  withoutRemoved,
} from './directory';

const V1 = 'a'.repeat(32);
const V2 = 'b'.repeat(32);
const CHECKED = '2026-11-30T10:00:00.123Z';
const SERVER_TIME = '2026-11-30T10:04:00.000Z';
const NOW = Date.parse(SERVER_TIME);
const DAY_MS = 86_400_000;
const NONE: DirectoryRemovals = { places: [] };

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
    generated_at: CHECKED,
    server_time: SERVER_TIME,
    updates_paused: false,
    removals: NONE,
    count: facilities.length,
    unchanged: false,
    facilities,
    ...overrides,
  };
}

const stored: StoredDirectory = {
  version: V1,
  confirmedAt: '2026-11-20T10:00:00+00:00',
  serverTime: '2026-11-20T10:00:00+00:00',
  receivedAt: Date.parse('2026-11-20T10:00:00Z'),
  updatesPaused: false,
  removals: NONE,
  facilities: [facility(1)],
};

describe('applying a snapshot', () => {
  it('replaces the copy with a complete, valid list', () => {
    const next = applySnapshot(stored, answer([facility(1), facility(2)], { version: V2 }), NOW);
    expect(next?.version).toBe(V2);
    expect(next?.facilities).toHaveLength(2);
    expect(next?.confirmedAt).toBe(CHECKED);
  });

  it('keeps the list and moves only the confirmed date when nothing changed', () => {
    const next = applySnapshot(
      stored,
      answer([], { unchanged: true, facilities: null, count: 1 }),
      NOW,
    );
    expect(next).toEqual({
      ...stored,
      confirmedAt: CHECKED,
      serverTime: SERVER_TIME,
      receivedAt: NOW,
    });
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
    expect(applySnapshot(stored, value, NOW)).toBeNull();
  });

  it('never accepts "unchanged" without a copy', () => {
    expect(applySnapshot(null, answer([], { unchanged: true, facilities: null }), NOW)).toBeNull();
  });

  it('accepts a valid empty list, so withdrawn facilities disappear', () => {
    expect(applySnapshot(stored, answer([], { version: V2 }), NOW)?.facilities).toEqual([]);
  });

  it('keeps the date of a paused list, and says that updates are paused', () => {
    const paused = { generated_at: stored.confirmedAt, updates_paused: true };
    for (const value of [
      answer([facility(1)], paused),
      answer([], { ...paused, unchanged: true, facilities: null }),
    ]) {
      const next = applySnapshot(stored, value, NOW);
      expect(next).toMatchObject({ confirmedAt: stored.confirmedAt, updatesPaused: true });
      // Updates start again with the same version: only then does the date move.
      const resumed = applySnapshot(next, answer([], { unchanged: true, facilities: null }), NOW);
      expect(resumed).toMatchObject({ confirmedAt: CHECKED, updatesPaused: false });
    }
  });

  it('refuses an answer without the server time or the paused state', () => {
    expect(applySnapshot(null, answer([], { server_time: undefined }), NOW)).toBeNull();
    expect(applySnapshot(null, answer([], { updates_paused: undefined }), NOW)).toBeNull();
  });

  it('compares real times, not text, across time zones', () => {
    // 11:30+02:00 is 09:30 UTC: earlier than the stored 10:00 UTC, although the text sorts later.
    const late = answer([], { version: V2, generated_at: '2026-11-20T11:30:00+02:00' });
    expect(applySnapshot(stored, late, NOW)).toBeNull();
  });

  it('shows hours in an unknown format as unavailable, also after being stored', () => {
    const next = applySnapshot(null, answer([{ ...facility(1), hours: 'always open' }]), NOW);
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
});

describe('safety removals', () => {
  const CHECK = '2026-11-01T08:00:00.000Z';
  const AFTER_CHECK = '2026-11-02T08:00:00.000Z';
  const removal = (active = true, removed_at = AFTER_CHECK, n = 1) => ({
    places: [{ id: facility(n).id, removed_at, active }],
  });
  const withRemovals = (removals: DirectoryRemovals): StoredDirectory => ({
    ...stored,
    removals,
    facilities: [facility(1, { last_verified_at: CHECK }), facility(2)],
  });
  const shown = (d: StoredDirectory) => withoutRemoved(d).map((f) => f.id);

  it('hide a place at once and change nothing else', () => {
    const before = withRemovals(NONE);
    const after = applyRemovals(before, removal());
    expect(after).toEqual({ ...before, removals: removal() });
    expect(shown(after)).toEqual([facility(2).id]);
    expect(usableFacilities(after, after.receivedAt).map((f) => f.id)).toEqual([facility(2).id]);
    // Still hidden after a restart, and on a phone with a wrong clock.
    expect(shown(parseStoredDirectory(JSON.stringify(after))!)).toEqual([facility(2).id]);
    expect(usableFacilities(after, 0).map((f) => f.id)).toEqual([facility(2).id]);
  });

  it.each([null, {}, '<html>', { places: null }, { places: [{ id: 'x' }] }])(
    'ignore an answer that is not valid (%j) and keep what is known',
    (value) => {
      const known = withRemovals(removal());
      expect(applyRemovals(known, value)).toBe(known);
      expect(applySnapshotRemovals(known, value)).toBe(known);
    },
  );

  it('keep hiding a restored place until its new entry arrives', () => {
    const restored = applyRemovals(withRemovals(removal()), removal(false));
    expect(shown(restored)).toEqual([facility(2).id]);
    const sameDate = { ...restored, facilities: [facility(1, { last_verified_at: AFTER_CHECK })] };
    expect(shown(sameDate)).toEqual([]);
    const checked = [facility(1, { last_verified_at: '2026-11-03T08:00:00.000Z' })];
    expect(shown({ ...restored, facilities: checked })).toEqual([facility(1).id]);
    // While the removal is active, even a newer check does not show it.
    expect(shown({ ...restored, removals: removal(), facilities: checked })).toEqual([]);
  });

  it('give the same result in any order, and are never lost', () => {
    const LATER = '2026-11-05T08:00:00.000Z';
    const answers = [
      removal(),
      removal(false),
      removal(true, LATER),
      removal(true, CHECK, 2),
      NONE,
    ];
    const orders = (rest: DirectoryRemovals[]): DirectoryRemovals[][] =>
      rest.length < 2
        ? [rest]
        : rest.flatMap((a, i) => orders(rest.filter((_, j) => j !== i)).map((o) => [a, ...o]));
    const expected = {
      places: [removal(true, LATER).places[0], removal(true, CHECK, 2).places[0]],
    };
    for (const order of orders(answers)) {
      const end = order.reduce<StoredDirectory>(applyRemovals, withRemovals(NONE));
      expect(end.removals).toEqual(expected);
      // The same answers again change nothing.
      expect(order.reduce<StoredDirectory>(applyRemovals, end)).toBe(end);
    }
  });

  it('are kept when the server forgets them, until it clearly restores the place', () => {
    const known = withRemovals(removal());
    expect(applyRemovals(known, NONE)).toBe(known);
    // A restore of an earlier removal does not end a later one.
    expect(applyRemovals(known, removal(false, CHECK))).toBe(known);
    expect(applyRemovals(known, removal(false)).removals).toEqual(removal(false));
    // A late copy of the removal does not undo its restore.
    const restored = withRemovals(removal(false));
    expect(applyRemovals(restored, removal())).toBe(restored);
    expect(
      applyRemovals(restored, removal(true, '2026-11-05T08:00:00Z')).removals.places[0]?.active,
    ).toBe(true);
    // The same place twice in one answer: the order does not matter.
    const twice = [...removal(false).places, ...removal().places];
    expect(applyRemovals(withRemovals(NONE), { places: twice }).removals).toEqual(removal(false));
    const first = applySnapshot(null, answer([], { removals: { places: twice.reverse() } }), NOW);
    expect(first?.removals).toEqual(removal(false));
  });

  it('arrive with every snapshot, also when paused or unchanged', () => {
    const paused = { generated_at: stored.confirmedAt, updates_paused: true, removals: removal() };
    for (const value of [
      answer([facility(1)], paused),
      answer([], { ...paused, unchanged: true, facilities: null }),
    ]) {
      const next = applySnapshot(stored, value, NOW);
      expect(next?.confirmedAt).toBe(stored.confirmedAt);
      expect(shown(next!)).toEqual([]);
    }
    expect(
      shown(applySnapshot(null, answer([facility(1)], { removals: removal() }), NOW)!),
    ).toEqual([]);
    expect(applySnapshot(null, answer([], { removals: undefined }), NOW)).toBeNull();
  });

  it('still count when the list itself is refused', () => {
    const late = { generated_at: '2026-11-01T10:00:00Z', removals: removal() };
    expect(applySnapshot(stored, answer([], late), NOW)).toBeNull();
    const after = applySnapshotRemovals(stored, answer([], late));
    expect(after).toEqual({ ...stored, removals: removal() });
  });
});

describe('web search answer', () => {
  it('never reads "unavailable", or an answer without its status, as an empty list', () => {
    const parse = (value: unknown) => searchAnswerSchema.safeParse(value);
    expect(parse({ status: 'ok', facilities: [] }).data).toEqual({ status: 'ok', facilities: [] });
    expect(parse({ status: 'unavailable', facilities: [] }).data).toEqual({
      status: 'unavailable',
    });
    for (const value of [[], {}, { facilities: [] }, { status: 'ok' }, { status: 'other' }, null]) {
      expect(parse(value).success).toBe(false);
    }
  });
});

describe('age limits', () => {
  const ago = (days: number) => new Date(NOW - days * DAY_MS).toISOString();
  /** Answered by the server just now; the phone's clock is wrong by clockError days. */
  const copy = (listAge: number, clockError: number, ...checked: number[]): StoredDirectory => ({
    version: V1,
    confirmedAt: ago(listAge),
    serverTime: ago(0),
    receivedAt: NOW + clockError * DAY_MS,
    updatesPaused: false,
    removals: NONE,
    facilities: checked.map((d, i) => facility(i + 1, { last_verified_at: ago(d) })),
  });
  const later = (directory: StoredDirectory, days: number) => directory.receivedAt + days * DAY_MS;

  it.each([0, 61, -50, -2500])('uses the real age when the clock is wrong by %s days', (error) => {
    const fresh = copy(0, error, 1);
    expect(isStale(fresh, later(fresh, 0))).toBe(false);
    expect(usableFacilities(fresh, later(fresh, 0))).toHaveLength(1);
    expect(isStale(fresh, later(fresh, STALE_AFTER_DAYS - 0.1))).toBe(false);
    expect(isStale(fresh, later(fresh, STALE_AFTER_DAYS))).toBe(true);
    expect(isTooOld(fresh, later(fresh, HIDE_AFTER_DAYS - 0.1))).toBe(false);
    expect(isTooOld(fresh, later(fresh, HIDE_AFTER_DAYS))).toBe(true);
    expect(usableFacilities(fresh, later(fresh, HIDE_AFTER_DAYS))).toEqual([]);
  });

  it('counts the age of a paused list from its own date, not from the answer', () => {
    const paused = copy(HIDE_AFTER_DAYS, 0, 70);
    expect(isTooOld(paused, later(paused, 0))).toBe(true);
    expect(isStale(copy(STALE_AFTER_DAYS, 0), NOW)).toBe(true);
  });

  it('warns when the server dated the list in the future by mistake', () => {
    expect(isStale(copy(-30, 0), NOW)).toBe(true);
    expect(isStale(copy(-30, -2500), later(copy(-30, -2500), 0))).toBe(true);
  });

  it('warns when the clock was moved back, and never makes the list look newer', () => {
    const directory = copy(0, 0, 1, PLACE_MAX_AGE_DAYS);
    expect(isStale(directory, later(directory, -30))).toBe(true);
    expect(referenceTime(directory, later(directory, -30))).toBe(NOW);
    expect(usableFacilities(directory, later(directory, -30)).map((f) => f.id)).toEqual([
      facility(1).id,
    ]);
  });

  it('hides a place once its own check is 180 days old, also offline', () => {
    const directory = copy(0, -50, PLACE_MAX_AGE_DAYS - 30.1, PLACE_MAX_AGE_DAYS - 30);
    expect(usableFacilities(directory, later(directory, 0))).toHaveLength(2);
    expect(usableFacilities(directory, later(directory, 30)).map((f) => f.id)).toEqual([
      facility(1).id,
    ]);
  });

  it('marks hours as out of date after 90 days, with the real time', () => {
    expect(hoursAreOld(ago(HOURS_MAX_AGE_DAYS - 0.1), NOW)).toBe(false);
    expect(hoursAreOld(ago(HOURS_MAX_AGE_DAYS), NOW)).toBe(true);
    expect(hoursAreOld('not a date', NOW)).toBe(true);
    const slow = copy(0, -2500);
    const now = referenceTime(slow, later(slow, 10));
    expect(hoursAreOld(ago(HOURS_MAX_AGE_DAYS - 10), now)).toBe(true);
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

  it('gives the distance and the public position of the facility, for directions', () => {
    const [first] = nearestFacilities([facility(1, { lat: 4.59 })], TOWNS[0], null);
    expect(first?.distance_km).toBe(1.1);
    // Where the place is (0027: public reference data), never where the person is.
    expect(first?.lat).toBe(4.59);
  });
});

describe('towns', () => {
  it('has towns in every region, once each, inside Cameroon', () => {
    for (const region of REGIONS)
      expect(TOWNS.filter((t) => t.region === region).length, region).toBeGreaterThan(3);
    expect(new Set(TOWNS.map((t) => t.id)).size).toBe(TOWNS.length);
    for (const t of TOWNS) {
      expect(t.lat, t.id).toBeGreaterThan(1.6);
      expect(t.lat, t.id).toBeLessThan(13.1);
      expect(t.lng, t.id).toBeGreaterThan(8.3);
      expect(t.lng, t.id).toBeLessThan(16.3);
    }
  });

  it('places towns whose name is shared with a village elsewhere', () => {
    const at = (id: string) => TOWNS.find((t) => t.id === id);
    expect(at('bamenda')).toMatchObject({ region: 'Nord-Ouest', lat: 5.96, lng: 10.15 });
    // Two places called Mfou in the same division, 42 km apart: this is the town.
    expect(at('mfou')).toMatchObject({ region: 'Centre', lat: 3.72, lng: 11.64 });
    expect(at('mokolo')).toMatchObject({ region: 'Extrême-Nord', lat: 10.74, lng: 13.8 });
  });
});

describe('for the facility card', () => {
  it('takes the day in Cameroon, one hour ahead of UTC', () => {
    expect(cameroonDay(Date.parse('2026-12-16T22:59:00Z'))).toBe('wed');
    expect(cameroonDay(Date.parse('2026-12-16T23:01:00Z'))).toBe('thu');
    expect(cameroonDay(Date.parse('2026-12-20T12:00:00Z'))).toBe('sun');
  });
});
