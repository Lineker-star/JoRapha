import { describe, expect, it } from 'vitest';

import { periodOf, readFilters, reviewErrorKey, reviewHref } from './review';

describe('audit review filters', () => {
  it('keeps only what it can read', () => {
    expect(
      readFilters({
        from: '2026-12-01',
        to: 'yesterday',
        action: 'break_glass',
        outcome: 'maybe',
        role: 'clinician',
        patient: 'jr-2345-6789-a',
        before: '2026-12-10T10:00:00.000Z',
      }),
    ).toEqual({
      from: '2026-12-01',
      to: null,
      action: 'break_glass',
      outcome: null,
      role: 'clinician',
      patient: 'JR-2345-6789-A',
      before: '2026-12-10T10:00:00.000Z',
      beforeId: null,
    });
    expect(readFilters({ role: "x' or 1=1", patient: ['a', 'b'] })).toMatchObject({
      role: null,
      patient: null,
    });
  });

  it('reads days in Cameroon time, the last one included', () => {
    const f = readFilters({ from: '2026-12-01', to: '2026-12-07' });
    expect(periodOf(f)).toEqual({
      from: '2026-11-30T23:00:00.000Z',
      to: '2026-12-07T23:00:00.000Z',
    });
    expect(periodOf(readFilters({}))).toEqual({ from: null, to: null });
  });

  it('builds the address of the next page with the same filters', () => {
    const f = readFilters({ action: 'denied' });
    expect(
      reviewHref(f, {
        occurred_at: '2026-12-10T10:00:00.000Z',
        id: '00000000-0000-4000-8000-000000000001',
      }),
    ).toBe(
      '/admin/audit?action=denied&before=2026-12-10T10%3A00%3A00.000Z&beforeId=00000000-0000-4000-8000-000000000001',
    );
    expect(reviewHref(readFilters({}))).toBe('/admin/audit');
  });

  it('names the errors', () => {
    expect(reviewErrorKey({ message: 'INVALID' })).toBe('invalid');
    expect(reviewErrorKey({ message: 'UNKNOWN_PATIENT' })).toBe('unknownPatient');
    expect(reviewErrorKey({ message: 'NOT_ALLOWED' })).toBe('unavailable');
  });
});
