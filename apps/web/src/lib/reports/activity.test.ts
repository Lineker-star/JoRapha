import { describe, expect, it } from 'vitest';

import {
  barWidth,
  cellOf,
  readFacility,
  readPeriod,
  reportErrorKey,
  reportSchema,
} from './activity';

describe('activity report', () => {
  it('reads months from the address and nothing else', () => {
    expect(readPeriod({ from: '2026-07', to: '2026-12' })).toEqual({
      from: '2026-07-01',
      to: '2026-12-01',
    });
    expect(readPeriod({ from: '2026-13', to: ['2026-01'] })).toEqual({ from: null, to: null });
    expect(readFacility({ org: '00000000-0000-4000-8000-000000000001' })).toBe(
      '00000000-0000-4000-8000-000000000001',
    );
    expect(readFacility({ org: "1' or 1=1" })).toBeNull();
  });

  it('never shows a hidden count as zero', () => {
    expect(cellOf(null)).toEqual({ kind: 'hidden' });
    expect(cellOf(0)).toEqual({ kind: 'count', value: 0 });
    expect(cellOf(8, true)).toEqual({ kind: 'atLeast', value: 8 });
  });

  it('draws bars against the largest shown month', () => {
    expect(barWidth([null, 8, 4], 1)).toBe(100);
    expect(barWidth([null, 8, 4], 2)).toBe(50);
    expect(barWidth([null, 8, 4], 0)).toBe(0);
    expect(barWidth([0, 0], 0)).toBe(0);
  });

  it('refuses a line it does not know, and a negative count', () => {
    const base = {
      organization: null,
      from: '2026-07',
      to: '2026-07',
      months: ['2026-07'],
      partial_month: null,
      threshold: 5,
      generated_at: '2026-12-15T08:00:00.000Z',
      facilities: [],
    };
    expect(
      reportSchema.safeParse({
        ...base,
        lines: [{ key: 'dispenses', counts: [null], total: 1, at_least: true }],
      }).success,
    ).toBe(true);
    expect(
      reportSchema.safeParse({
        ...base,
        lines: [{ key: 'patients', counts: [5], total: 5, at_least: false }],
      }).success,
    ).toBe(false);
    expect(
      reportSchema.safeParse({
        ...base,
        lines: [{ key: 'dispenses', counts: [-1], total: 0, at_least: false }],
      }).success,
    ).toBe(false);
  });

  it('names the errors', () => {
    expect(reportErrorKey({ message: 'INVALID' })).toBe('invalid');
    expect(reportErrorKey({ message: 'UNKNOWN_FACILITY' })).toBe('unknownFacility');
    expect(reportErrorKey({ message: 'NOT_ALLOWED' })).toBe('unavailable');
  });
});
