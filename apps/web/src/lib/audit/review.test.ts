import { describe, expect, it } from 'vitest';

import {
  periodOf,
  readCursor,
  readFilters,
  readPatient,
  reviewErrorKey,
  reviewHref,
} from './review';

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
      }),
    ).toEqual({
      from: '2026-12-01',
      to: null,
      action: 'break_glass',
      outcome: null,
      role: 'clinician',
      patient: 'JR-2345-6789-A',
    });
    expect(readFilters({ role: "x' or 1=1", patient: ['a', 'b'] })).toMatchObject({
      role: null,
      patient: null,
    });
  });

  it('tells a mistyped JoRapha ID from none', () => {
    expect(readPatient('  jr-2345-6789-a ')).toBe('JR-2345-6789-A');
    expect(readPatient('')).toBeNull();
    expect(readPatient(undefined)).toBeNull();
    expect(readPatient('JR-2345-6789')).toBe(false);
    expect(readPatient('JR-2345-6789-1')).toBe(false);
  });

  it('reads where a page starts', () => {
    expect(
      readCursor({
        before: '2026-12-10T10:00:00.000Z',
        beforeId: '00000000-0000-4000-8000-000000000001',
      }),
    ).toEqual({
      before: '2026-12-10T10:00:00.000Z',
      beforeId: '00000000-0000-4000-8000-000000000001',
    });
    expect(
      readCursor({ before: 'soon', beforeId: '00000000-0000-4000-8000-000000000001' }),
    ).toEqual({ before: null, beforeId: null });
  });

  it('reads days in Cameroon time, the last one included', () => {
    const f = readFilters({ from: '2026-12-01', to: '2026-12-07' });
    expect(periodOf(f)).toEqual({
      from: '2026-11-30T23:00:00.000Z',
      to: '2026-12-07T23:00:00.000Z',
    });
    expect(periodOf(readFilters({}))).toEqual({ from: null, to: null });
  });

  it('never puts a filter in the address of the next page', () => {
    expect(
      reviewHref({
        occurred_at: '2026-12-10T10:00:00.000Z',
        id: '00000000-0000-4000-8000-000000000001',
      }),
    ).toBe(
      '/admin/audit?before=2026-12-10T10%3A00%3A00.000Z&beforeId=00000000-0000-4000-8000-000000000001',
    );
    expect(reviewHref()).toBe('/admin/audit');
  });

  it('names the errors', () => {
    expect(reviewErrorKey({ message: 'INVALID' })).toBe('invalid');
    expect(reviewErrorKey({ message: 'UNKNOWN_PATIENT' })).toBe('unknownPatient');
    expect(reviewErrorKey({ message: 'NOT_ALLOWED' })).toBe('unavailable');
  });
});
