import { describe, expect, it } from 'vitest';

import {
  cliniciansOf,
  activeFilters,
  addDays,
  dayPartOf,
  filterSlots,
  fold,
  initials,
  matchesName,
  matchesSpecialty,
  readSearch,
  searchHref,
  specialtiesOf,
} from './search';

const today = '2026-12-15';
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const slot = (over: Partial<Parameters<typeof filterSlots>[0][number]>) => ({
  starts_at: '2026-12-16T08:00:00.000Z', // 09:00 in Cameroon
  channel: 'in_person' as const,
  practitioner_name: 'Dr Test Mballa',
  organization_id: A,
  organization_name: 'CSI Test Bétaré-Oya',
  location_name: 'Consultation',
  price_xaf: 3000,
  ...over,
});

describe('booking search', () => {
  it('keeps only what it can read', () => {
    expect(
      readSearch(
        {
          q: ' mballa ',
          org: A,
          channel: 'video',
          from: '2026-12-20',
          days: '28',
          part: 'evening',
          max: '5000',
          sort: 'price',
        },
        today,
      ),
    ).toEqual({
      org: A,
      channel: 'video',
      from: '2026-12-20',
      days: 28,
      part: 'evening',
      maxPrice: 5000,
      sort: 'price',
    });
    expect(
      readSearch(
        {
          q: 'a',
          org: 'x',
          channel: 'fax',
          from: '2027-02-01',
          days: '9',
          max: '-1',
          sort: 'name',
        },
        today,
      ),
    ).toEqual({
      org: null,
      channel: null,
      from: null,
      days: 14,
      part: null,
      maxPrice: null,
      sort: 'soonest',
    });
    expect(readSearch({ from: '2026-12-14' }, today).from).toBeNull();
  });

  it('counts days and folds accents', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(fold('Bétaré-Oya')).toBe('betare-oya');
  });

  it('reads the part of the day in Cameroon time', () => {
    expect(dayPartOf('2026-12-16T08:00:00.000Z')).toBe('morning');
    expect(dayPartOf('2026-12-16T11:00:00.000Z')).toBe('afternoon');
    expect(dayPartOf('2026-12-16T16:00:00.000Z')).toBe('evening');
  });

  it('finds slots by name, place, facility, channel, time and price', () => {
    const slots = [
      slot({}),
      slot({
        organization_id: B,
        organization_name: 'Hôpital Test Garoua',
        practitioner_name: 'Dr Ngo',
      }),
      slot({ channel: 'video', price_xaf: 0, starts_at: '2026-12-16T17:00:00.000Z' }),
      slot({ price_xaf: null }),
    ];
    const base = readSearch({}, today);
    expect(slots.filter((s) => matchesName(s, 'betare mballa'))).toHaveLength(3);
    expect(slots.filter((s) => matchesName(s, 'GAROUA'))).toHaveLength(1);
    expect(slots.filter((s) => matchesName(s, ' a '))).toHaveLength(4);
    expect(filterSlots(slots, { ...base, org: B })).toHaveLength(1);
    expect(filterSlots(slots, { ...base, channel: 'video' })).toHaveLength(1);
    expect(filterSlots(slots, { ...base, part: 'evening' })).toHaveLength(1);
    // An unknown price never counts as a low one.
    expect(filterSlots(slots, { ...base, maxPrice: 3000 })).toHaveLength(3);
    expect(filterSlots(slots, { ...base, maxPrice: 0 })).toHaveLength(1);
  });

  it('sorts by price, unknown prices last', () => {
    const slots = [slot({ price_xaf: null }), slot({ price_xaf: 5000 }), slot({ price_xaf: 0 })];
    expect(
      filterSlots(slots, { ...readSearch({}, today), sort: 'price' }).map((s) => s.price_xaf),
    ).toEqual([0, 5000, null]);
  });

  it('builds the address of a search and counts its filters', () => {
    // The typed search never goes into the address.
    const s = readSearch({ q: 'ngo', channel: 'audio', days: '7' }, today);
    expect(searchHref(s)).toBe('/patient/book?channel=audio&days=7');
    expect(searchHref(readSearch({}, today))).toBe('/patient/book');
    expect(activeFilters(s)).toBe(2);
  });
});

describe('specialties', () => {
  const rows = [
    { specialty_code: 'paediatrics' },
    { specialty_code: null },
    { specialty_code: 'general_practice' },
    { specialty_code: 'paediatrics' },
    { specialty_code: 'astrology' },
    { specialty_code: 'other' },
  ];

  it('lists the known specialties found, once each, in the approved order, without "other"', () => {
    expect(specialtiesOf(rows)).toEqual(['general_practice', 'paediatrics']);
    expect(specialtiesOf([])).toEqual([]);
  });

  it('matches the chosen specialty only, and everything when none is chosen', () => {
    expect(rows.filter((r) => matchesSpecialty(r, 'paediatrics'))).toHaveLength(2);
    expect(rows.filter((r) => matchesSpecialty(r, null))).toHaveLength(6);
    expect(matchesSpecialty({ specialty_code: null }, 'surgery')).toBe(false);
  });
});

describe('clinicians', () => {
  const P = '00000000-0000-4000-8000-0000000000a1';
  const Q = '00000000-0000-4000-8000-0000000000a2';
  const row = (over: Partial<Parameters<typeof cliniciansOf>[0][number]>) => ({
    slot_id: 's1',
    practitioner_id: P,
    practitioner_name: 'Dr Test Mballa',
    organization_name: 'CSI Test Bétaré-Oya',
    channel: 'in_person' as const,
    starts_at: '2026-12-16T08:00:00.000Z',
    specialty_code: 'general_practice',
    ...over,
  });

  it('groups free times by clinician, soonest clinician first', () => {
    const cards = cliniciansOf([
      row({ starts_at: '2026-12-17T08:00:00.000Z' }),
      row({
        practitioner_id: Q,
        practitioner_name: 'Dr Test Abena',
        starts_at: '2026-12-16T09:00:00.000Z',
      }),
      row({
        starts_at: '2026-12-16T10:00:00.000Z',
        channel: 'video',
        organization_name: 'Hôpital Test Bertoua',
      }),
    ]);
    expect(cards.map((c) => c.id)).toEqual([Q, P]);
    expect(cards[1]).toEqual({
      id: P,
      name: 'Dr Test Mballa',
      specialties: ['general_practice'],
      facilities: ['CSI Test Bétaré-Oya', 'Hôpital Test Bertoua'],
      channels: ['in_person', 'video'],
      next: '2026-12-16T10:00:00.000Z',
      soon: [
        {
          slot_id: 's1',
          starts_at: '2026-12-16T10:00:00.000Z',
          channel: 'video',
          organization_name: 'Hôpital Test Bertoua',
        },
        {
          slot_id: 's1',
          starts_at: '2026-12-17T08:00:00.000Z',
          channel: 'in_person',
          organization_name: 'CSI Test Bétaré-Oya',
        },
      ],
      count: 2,
    });
  });

  it('makes initials without the title, and nothing from a missing name', () => {
    expect(initials('Dr Test Mballa')).toBe('TM');
    expect(initials('Pr. Élise Ngo-Bell')).toBe('ÉB');
    expect(initials('Fadimatou')).toBe('F');
    expect(initials(null)).toBe('');
  });

  it('keeps only known declared specialties and copes with a missing name', () => {
    const [card] = cliniciansOf([
      row({ practitioner_name: null, specialty_code: null }),
      row({ specialty_code: 'other' }),
      row({ specialty_code: 'astrology' }),
    ]);
    expect(card?.name).toBe('Dr Test Mballa');
    expect(card?.specialties).toEqual([]);
    expect(cliniciansOf([row({ practitioner_name: null })])[0]?.name).toBeNull();
    expect(cliniciansOf([])).toEqual([]);
  });
});
