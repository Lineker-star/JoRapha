import { describe, expect, it } from 'vitest';

import { doualaDay } from '../scheduling/rules';

import { dayDate, followUpErrorKey } from './rules';

describe('follow-up', () => {
  it('maps database codes to messages', () => {
    expect(followUpErrorKey({ message: 'DATE_INVALID', code: '22023' })).toBe('date');
    expect(followUpErrorKey({ message: 'permission denied', code: '42501' })).toBe('notAllowed');
    expect(followUpErrorKey({ message: 'constructor' })).toBe('tryAgain');
  });

  it('keeps a calendar day on the same day in Cameroon', () => {
    expect(doualaDay(dayDate('2026-12-31').toISOString())).toBe('2026-12-31');
  });
});
