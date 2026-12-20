import { describe, expect, it } from 'vitest';

import { FREE_TIMES_DAYS, freeTimesCopyId, usableFreeTimes } from './freeTimesCopy';

const now = new Date('2026-12-20T08:00:00Z');
const slot = (startsAt: string) => ({
  slot_id: '00000000-0000-4000-8000-000000000001',
  starts_at: startsAt,
  ends_at: startsAt,
  channel: 'in_person',
  connectivity: 'none',
  practitioner_id: '00000000-0000-4000-8000-000000000002',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  price_xaf: 2000,
  price_source: 'facility_approved',
  price_updated_at: '2026-12-01T07:00:00+00:00',
  specialty_code: null,
});
const people = { people: [{ patientId: 'p-1', name: null, isSelf: true }], hidden: false };
const later = slot('2026-12-21T08:00:00+00:00');
const soon = slot('2026-12-20T09:00:00+00:00');

describe('free times saved on the phone', () => {
  it('has its own entry per account', () => {
    expect(freeTimesCopyId('u-1')).toBe('u-1#free-times');
  });

  it('offers only times at least 2 hours ahead, with the people saved with them', () => {
    const saved = new Date('2026-12-19T08:00:00Z');
    const usable = usableFreeTimes({ slots: [later, soon], people }, saved, now);
    expect(usable?.slots.map((s) => s.starts_at)).toEqual([later.starts_at]);
    expect(usable?.people).toEqual(people);
  });

  it('offers nothing older than 7 days, damaged, or with no time left', () => {
    const old = new Date(now.getTime() - (FREE_TIMES_DAYS * 86_400_000 + 1));
    expect(usableFreeTimes({ slots: [later], people }, old, now)).toBeNull();
    expect(usableFreeTimes({ slots: 'x', people }, now, now)).toBeNull();
    expect(usableFreeTimes({ slots: [later], people: { people: [{}] } }, now, now)).toBeNull();
    expect(usableFreeTimes({ slots: [soon], people }, now, now)).toBeNull();
    expect(usableFreeTimes(null, now, now)).toBeNull();
  });
});
