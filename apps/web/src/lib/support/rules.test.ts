import { describe, expect, it } from 'vitest';

import { fromDouala, nextStatuses, requestTone, supportErrorKey } from './rules';

describe('support', () => {
  it('maps database codes to messages', () => {
    expect(supportErrorKey({ message: 'TOO_MANY', code: '22023' })).toBe('tooMany');
    expect(supportErrorKey({ message: 'permission denied', code: '42501' })).toBe('notAllowed');
    expect(supportErrorKey({ message: 'toString' })).toBe('tryAgain');
  });

  it('marks what waits for the reader', () => {
    expect(requestTone('waiting', false)).toBe('warning');
    expect(requestTone('open', false)).toBe('brand');
    expect(requestTone('open', true)).toBe('warning');
    expect(requestTone('waiting', true)).toBe('brand');
    expect(requestTone('closed', true)).toBe('neutral');
  });

  it('never puts an incident back to not started', () => {
    expect(nextStatuses('open')).toContain('open');
    expect(nextStatuses('resolved')).toEqual(['investigating', 'resolved']);
  });

  it('reads a typed time as Cameroon time', () => {
    expect(fromDouala('2026-12-14T09:30').toISOString()).toBe('2026-12-14T08:30:00.000Z');
  });
});
