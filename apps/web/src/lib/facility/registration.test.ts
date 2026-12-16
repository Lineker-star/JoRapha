import { describe, expect, it } from 'vitest';

import { registrationErrorKey } from './registration';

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
