import { describe, expect, it } from 'vitest';

import { pharmacyErrorKey, remaining, stockMessage } from './rules';

describe('pharmacy rules', () => {
  it('never says a bare "in stock": fresh stock comes with its age, stale says call to confirm', () => {
    expect(
      stockMessage({ band: 'available', age_hours: 3, stale: false, source: 'pharmacy' }),
    ).toEqual({
      key: 'fresh',
      band: 'available',
      age: { unit: 'hours', count: 3 },
    });
    expect(
      stockMessage({ band: 'available', age_hours: 30, stale: true, source: 'pharmacy' }).key,
    ).toBe('stale');
    expect(
      stockMessage({ band: 'low', age_hours: 0, stale: false, source: 'pharmacy' }).age.unit,
    ).toBe('minutes');
    expect(
      stockMessage({ band: 'out', age_hours: 72, stale: true, source: 'pharmacy' }).age,
    ).toEqual({ unit: 'days', count: 3 });
  });

  it('computes what is left to dispense', () => {
    expect(remaining({ dispensed: 10, prescription: { quantity: 20 } as never })).toBe(10);
    expect(remaining({ dispensed: 25, prescription: { quantity: 20 } as never })).toBe(0);
  });

  it('maps refusals to message keys', () => {
    expect(pharmacyErrorKey({ message: 'EXCEEDS_PRESCRIPTION' })).toBe('exceeds');
    expect(pharmacyErrorKey({ message: 'ALREADY_SENT' })).toBe('alreadySent');
    expect(pharmacyErrorKey({ code: '42501', message: 'x' })).toBe('notAllowed');
    expect(pharmacyErrorKey({ message: 'boom' })).toBe('tryAgain');
  });
});
