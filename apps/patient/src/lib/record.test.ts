import { describe, expect, it } from 'vitest';

import { birthKey, isNetworkError, parseBirthDate, parsePhone, recordErrorKey } from './record';

describe('record helpers', () => {
  it('maps database refusals to message keys and never shows unknown text', () => {
    expect(recordErrorKey({ message: 'REGISTRATION_CLOSED', code: '42501' })).toBe(
      'registrationClosed',
    );
    expect(recordErrorKey({ message: 'BIRTH_DATE_UNCERTAIN' })).toBe('birthDateUncertain');
    expect(recordErrorKey({ message: 'AGE_RULES_MISSING', code: '22023' })).toBe('ageRulesMissing');
    expect(recordErrorKey({ message: 'NOT_ACTIVE', code: '22023' })).toBe('notActive');
    expect(recordErrorKey({ message: 'permission denied', code: '42501' })).toBe('notAllowed');
    expect(recordErrorKey({ message: 'RATE_LIMITED', code: 'PT429' })).toBe('rateLimited');
    expect(recordErrorKey({ message: 'something internal' })).toBe('tryAgain');
  });

  it('accepts only real past birth dates', () => {
    const today = new Date('2026-12-11T00:00:00Z');
    expect(parseBirthDate('', today)).toBeUndefined();
    expect(parseBirthDate('1990-04-12', today)).toBe('1990-04-12');
    expect(parseBirthDate('1990-02-30', today)).toBeNull();
    expect(parseBirthDate('2027-01-01', today)).toBeNull();
    expect(parseBirthDate('12/04/1990', today)).toBeNull();
  });

  it('accepts Cameroon phones only', () => {
    expect(parsePhone('')).toBeUndefined();
    expect(parsePhone('6 70 00 00 01')).toBe('+237670000001');
    expect(parsePhone('+33 6 00 00 00 00')).toBeNull();
  });

  it('tells a lost answer apart from a refusal', () => {
    expect(isNetworkError({ code: '', message: 'TypeError: Network request failed' })).toBe(true);
    expect(isNetworkError(new TypeError('Network request failed'))).toBe(true);
    expect(isNetworkError({ code: '42501', message: 'denied' })).toBe(false);
    expect(isNetworkError({ code: 'P0001', message: 'REASON_REQUIRED' })).toBe(false);
  });

  it('never shows a year-only birth date as an exact day', () => {
    expect(birthKey('2015-01-01', 'year')).toEqual({
      key: 'mobile.record.bornYear',
      values: { year: '2015' },
    });
    expect(birthKey('2015-03-09', 'exact').values).toEqual({ date: '2015-03-09' });
    expect(birthKey(null, 'exact').key).toBe('registration.profile.bornUnknown');
  });
});
