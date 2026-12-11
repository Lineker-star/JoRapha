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
  it('offers confirm or decline for a request', () => {
    expect(clinicianActions('requested', '2026-12-12T10:00:00Z', now)).toEqual([
      'confirm',
      'decline',
    ]);
  });
  it('offers no-show only after the start of a confirmed visit', () => {
    expect(clinicianActions('confirmed', '2026-12-12T10:00:00Z', now)).toEqual([
      'checkIn',
      'cancel',
    ]);
    expect(clinicianActions('confirmed', '2026-12-11T09:00:00Z', now)).toEqual([
      'checkIn',
      'noShow',
    ]);
  });
  it('never offers cancellation once the consultation started', () => {
    expect(clinicianActions('in_progress', '2026-12-11T09:00:00Z', now)).toEqual(['complete']);
    expect(clinicianActions('completed', '2026-12-11T09:00:00Z', now)).toEqual([]);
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
