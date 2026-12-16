import { describe, expect, it } from 'vitest';

import { registrationErrorKey, sameName, unusualServices } from './registration';

describe('sameName', () => {
  it('ignores accents, case and order, and sees another person', () => {
    expect(sameName('Élise  Test-Abena', 'test abena ELISE')).toBe(true);
    expect(sameName('Élise Abena', 'Élise Ngono')).toBe(false);
  });
});

describe('unusualServices', () => {
  it('points at services a pharmacy or a laboratory does not usually offer', () => {
    expect(unusualServices('pharmacy', ['pharmacy', 'maternity'])).toEqual(['maternity']);
    expect(unusualServices('laboratory', ['laboratory', 'other'])).toEqual([]);
    expect(unusualServices('hospital', ['maternity', 'pharmacy'])).toEqual([]);
  });
});

describe('registrationErrorKey', () => {
  it('names the refusals of the database', () => {
    expect(registrationErrorKey({ code: '22023', message: 'TOO_MANY' })).toBe('tooMany');
    expect(registrationErrorKey({ code: '42501', message: 'OWN_APPLICATION' })).toBe(
      'ownApplication',
    );
  });

  it('never shows an unknown database message', () => {
    expect(registrationErrorKey({ code: '42501', message: 'permission denied' })).toBe(
      'notAllowed',
    );
    expect(registrationErrorKey({ code: 'XX000', message: 'toString' })).toBe('tryAgain');
  });
});
