import { describe, expect, it } from 'vitest';

import {
  clinicianActions,
  doualaDay,
  doualaToday,
  groupByDay,
  refusalKey,
  schedulingErrorKey,
} from './rules';

describe('Cameroon time', () => {
  it('uses the Douala calendar day, not the device day', () => {
    // 23:30 UTC is already 00:30 the next day in Douala (UTC+1).
    expect(doualaToday(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12');
    expect(doualaDay('2026-12-11T22:59:00Z')).toBe('2026-12-11');
  });

  it('groups slots by Douala day in their order', () => {
    const groups = groupByDay([
      { starts_at: '2026-12-11T08:00:00Z' },
      { starts_at: '2026-12-11T23:15:00Z' },
      { starts_at: '2026-12-12T09:00:00Z' },
    ]);
    expect(groups.map(([d, rows]) => [d, rows.length])).toEqual([
      ['2026-12-11', 1],
      ['2026-12-12', 2],
    ]);
  });
});

describe('clinician steps', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const at = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });
  it('offers confirm or decline for a live request, nothing once the hold ran out', () => {
    expect(
      clinicianActions(
        {
          status: 'requested',
          channel: 'video',
          ...at('2026-12-12T10:00:00Z', '2026-12-12T10:30:00Z'),
          holdExpiresAt: '2026-12-11T12:00:00Z',
        },
        now,
      ),
    ).toEqual(['confirm', 'decline']);
    expect(
      clinicianActions(
        {
          status: 'requested',
          channel: 'video',
          ...at('2026-12-12T10:00:00Z', '2026-12-12T10:30:00Z'),
          holdExpiresAt: '2026-12-11T09:59:00Z',
        },
        now,
      ),
    ).toEqual([]);
  });
  it('offers check-in only from 2 h before an in-person visit', () => {
    expect(
      clinicianActions(
        {
          status: 'confirmed',
          channel: 'in_person',
          ...at('2026-12-12T10:00:00Z', '2026-12-12T10:30:00Z'),
        },
        now,
      ),
    ).toEqual(['cancel']);
    expect(
      clinicianActions(
        {
          status: 'confirmed',
          channel: 'in_person',
          ...at('2026-12-11T11:30:00Z', '2026-12-11T12:00:00Z'),
        },
        now,
      ),
    ).toEqual(['checkIn', 'cancel']);
  });
  it('starts remote visits from confirmed, from 15 min before', () => {
    expect(
      clinicianActions(
        {
          status: 'confirmed',
          channel: 'video',
          ...at('2026-12-11T10:10:00Z', '2026-12-11T10:40:00Z'),
        },
        now,
      ),
    ).toEqual(['start', 'cancel']);
    expect(
      clinicianActions(
        {
          status: 'confirmed',
          channel: 'audio',
          ...at('2026-12-11T11:00:00Z', '2026-12-11T11:30:00Z'),
        },
        now,
      ),
    ).toEqual(['cancel']);
  });
  it('offers no-show only after the start, and never cancellation once the consultation started', () => {
    expect(
      clinicianActions(
        {
          status: 'confirmed',
          channel: 'in_person',
          ...at('2026-12-11T09:00:00Z', '2026-12-11T09:30:00Z'),
        },
        now,
      ),
    ).toEqual(['noShow']);
    expect(
      clinicianActions(
        {
          status: 'checked_in',
          channel: 'in_person',
          ...at('2026-12-11T09:50:00Z', '2026-12-11T10:20:00Z'),
        },
        now,
      ),
    ).toEqual(['start', 'patientLeft']);
    expect(
      clinicianActions(
        {
          status: 'in_progress',
          channel: 'in_person',
          ...at('2026-12-11T09:00:00Z', '2026-12-11T09:30:00Z'),
        },
        now,
      ),
    ).toEqual(['complete']);
    expect(
      clinicianActions(
        {
          status: 'completed',
          channel: 'in_person',
          ...at('2026-12-11T09:00:00Z', '2026-12-11T09:30:00Z'),
        },
        now,
      ),
    ).toEqual([]);
  });
});

describe('error mapping', () => {
  it('maps database codes and refusals to translation keys', () => {
    expect(schedulingErrorKey({ message: 'SELF_APPROVAL' })).toBe('selfApproval');
    expect(schedulingErrorKey({ code: '42501', message: 'whatever' })).toBe('notAllowed');
    expect(schedulingErrorKey({ message: 'constructor' })).toBe('tryAgain');
    expect(refusalKey('PRICE_CHANGED')).toBe('priceChanged');
    expect(refusalKey('UNKNOWN')).toBe('tryAgain');
  });
});
