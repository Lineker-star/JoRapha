import { describe, expect, it } from 'vitest';

import {
  cameroonDate,
  isRetryable,
  parseHelped,
  parseSlots,
  refusalKey,
  schedulingErrorKey,
} from './scheduling';

describe('booking rules shared by the website and the phone app', () => {
  it('sends again only what may never have arrived', () => {
    expect(isRetryable(schedulingErrorKey({}))).toBe(true);
    expect(isRetryable(schedulingErrorKey({ code: 'PT429' }))).toBe(true);
    for (const code of ['SLOT_TAKEN', 'PRICE_CHANGED', 'PATIENT_BUSY', 'NOT_ALLOWED'])
      expect(isRetryable(refusalKey(code)), code).toBe(false);
  });

  it('takes the day in Cameroon', () => {
    expect(cameroonDate(Date.parse('2026-12-16T22:59:00Z'))).toBe('2026-12-16');
    expect(cameroonDate(Date.parse('2026-12-16T23:01:00Z'))).toBe('2026-12-17');
  });

  it('refuses a time in an unexpected shape', () => {
    expect(() => parseSlots([{ slot_id: 'x' }])).toThrow();
    expect(() => parseSlots(null)).toThrow();
    expect(() => parseHelped({})).toThrow();
    expect(parseSlots([])).toEqual([]);
  });
});
