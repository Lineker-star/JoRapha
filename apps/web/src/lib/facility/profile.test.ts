import { describe, expect, it } from 'vitest';

import {
  checkState,
  declarationEnough,
  dayFromHours,
  dayText,
  hoursFromForm,
  normalPhone,
  placeErrorKey,
} from './profile';

const form = (values: Record<string, string>) => (name: string) => values[name] ?? '';
const closedWeek = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [`${d}.mode`, 'unknown']),
);

describe('opening hours in the form', () => {
  it('reads what is stored', () => {
    const hours = {
      mon: '07:30-12:00, 14:00-17:00',
      tue: '00:00-24:00',
      wed: null,
      thu: '20:00-24:00',
      fri: 'all day',
    };
    expect(dayFromHours(hours, 'mon')).toMatchObject({
      mode: 'open',
      from: '07:30',
      to: '12:00',
      from2: '14:00',
      to2: '17:00',
    });
    expect(dayFromHours(hours, 'tue').mode).toBe('allday');
    expect(dayFromHours(hours, 'wed').mode).toBe('closed');
    expect(dayFromHours(hours, 'thu')).toMatchObject({ mode: 'open', from: '20:00', to: '00:00' });
    // Text that cannot be read must be chosen again: it never becomes "closed" by itself.
    expect(dayFromHours(hours, 'fri').mode).toBe('');
    expect(dayFromHours(hours, 'sat').mode).toBe('unknown');
    expect(dayFromHours(null, 'sun').mode).toBe('unknown');
  });

  it('writes what was chosen', () => {
    expect(
      hoursFromForm(
        form({
          ...closedWeek,
          'mon.mode': 'open',
          'mon.from': '07:30',
          'mon.to': '12:00',
          'mon.from2': '14:00',
          'mon.to2': '17:00',
          'tue.mode': 'allday',
          'wed.mode': 'closed',
          'thu.mode': 'open',
          'thu.from': '20:00',
          'thu.to': '00:00',
        }),
      ),
    ).toEqual({
      mon: '07:30-12:00, 14:00-17:00',
      tue: '00:00-24:00',
      wed: null,
      thu: '20:00-24:00',
    });
  });

  it('refuses a day without a choice or without valid times', () => {
    expect(hoursFromForm(form({ ...closedWeek, 'mon.mode': '' }))).toBe('incomplete');
    expect(hoursFromForm(form({ ...closedWeek, 'mon.mode': 'open', 'mon.from': '08:00' }))).toBe(
      'incomplete',
    );
    expect(
      hoursFromForm(
        form({ ...closedWeek, 'mon.mode': 'open', 'mon.from': '08:00', 'mon.to': '08:00' }),
      ),
    ).toBe('incomplete');
    expect(
      hoursFromForm(
        form({
          ...closedWeek,
          'mon.mode': 'open',
          'mon.from': '08:00',
          'mon.to': '12:00',
          'mon.from2': '14:00',
        }),
      ),
    ).toBe('incomplete');
  });

  it('gives null when no day is given', () => {
    expect(hoursFromForm(form(closedWeek))).toBeNull();
  });

  it('reads a day aloud', () => {
    const words = { closed: 'Closed', allDay: 'Open 24 hours', notGiven: 'Not given' };
    expect(dayText({ mon: null, tue: '00:00-24:00' }, 'mon', words)).toBe('Closed');
    expect(dayText({ mon: null, tue: '00:00-24:00' }, 'tue', words)).toBe('Open 24 hours');
    expect(dayText({ mon: null }, 'wed', words)).toBe('Not given');
  });
});

describe('details', () => {
  it('tidies phone numbers', () => {
    expect(normalPhone('6 50 00 01 11')).toBe('+237650000111');
    expect(normalPhone('00237 650-000-111')).toBe('+237650000111');
    expect(normalPhone('+237 (650) 000 111')).toBe('+237650000111');
    expect(normalPhone('12345')).toBe('12345');
  });

  it('says when a check ends', () => {
    const now = Date.parse('2026-12-15T10:00:00Z');
    expect(checkState(null, now)).toBe('none');
    expect(checkState('2026-12-01T10:00:00Z', now)).toBe('ended');
    expect(checkState('2026-12-30T10:00:00Z', now)).toBe('soon');
    expect(checkState('2027-03-30T10:00:00Z', now)).toBe('ok');
  });

  it('names the errors of the database', () => {
    expect(placeErrorKey({ message: 'PLACE_CHANGED' })).toBe('placeChanged');
    expect(placeErrorKey({ message: 'OWN_FACILITY', code: '42501' })).toBe('ownFacility');
    expect(placeErrorKey({ message: 'permission denied', code: '42501' })).toBe('notAllowed');
    expect(placeErrorKey({ message: 'toString' })).toBe('tryAgain');
  });
});

describe("the facility's word", () => {
  const now = Date.parse('2026-12-15T10:00:00Z');
  const open = { status: 'active' };
  it('is enough to confirm, or for hours, of an open place with a current check', () => {
    expect(declarationEnough({ changes: [] }, open, '2026-10-01T10:00:00Z', now)).toBe(true);
    expect(declarationEnough({ changes: ['hours'] }, open, '2026-10-01T10:00:00Z', now)).toBe(true);
  });
  it('is not enough for anything else', () => {
    expect(declarationEnough({ changes: ['phone'] }, open, '2026-10-01T10:00:00Z', now)).toBe(
      false,
    );
    expect(
      declarationEnough({ changes: [] }, { status: 'suspended' }, '2026-10-01T10:00:00Z', now),
    ).toBe(false);
    expect(declarationEnough({ changes: [] }, open, null, now)).toBe(false);
    expect(declarationEnough({ changes: [] }, open, '2026-05-01T10:00:00Z', now)).toBe(false);
  });
});
