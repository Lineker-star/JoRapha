import { describe, expect, it } from 'vitest';

import { answerText, communityErrorKey, phoneClockLooksWrong, syncHealth } from './rules';

describe('community supervisor rules', () => {
  it('flags a visit time the phone clock cannot have right', () => {
    const received = '2026-12-11T12:00:00Z';
    expect(phoneClockLooksWrong(null, received)).toBe(false);
    expect(phoneClockLooksWrong('2026-12-11T08:00:00Z', received)).toBe(false);
    expect(phoneClockLooksWrong('2026-12-11T12:05:00Z', received)).toBe(false); // small drift
    expect(phoneClockLooksWrong('2026-12-12T12:00:00Z', received)).toBe(true); // after receipt
    expect(phoneClockLooksWrong('2026-11-01T12:00:00Z', received)).toBe(false); // weeks offline
    expect(phoneClockLooksWrong('2026-01-01T12:00:00Z', received)).toBe(true); // months before
    expect(phoneClockLooksWrong('1970-01-01T00:00:00Z', received)).toBe(true); // reset phone
    expect(phoneClockLooksWrong('not a date', received)).toBe(true);
  });

  it('rates sync health from the last sync', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    expect(syncHealth(null, now)).toBe('never');
    expect(syncHealth('2026-12-11T00:00:00Z', now)).toBe('ok');
    expect(syncHealth('2026-12-09T12:00:00Z', now)).toBe('late');
    expect(syncHealth('2026-12-01T12:00:00Z', now)).toBe('stale');
  });

  it('shows answers with the form labels', () => {
    const yesNo = { yes: 'Oui', no: 'Non' };
    expect(answerText({ type: 'boolean' }, true, 'fr', yesNo)).toBe('Oui');
    expect(answerText({ type: 'number', unit: 'mm' }, 110, 'fr', yesNo)).toBe('110 mm');
    expect(
      answerText(
        {
          type: 'choice',
          choices: [{ value: 'some', label_fr: 'Pour certains', label_en: 'For some' }],
        },
        'some',
        'en',
        yesNo,
      ),
    ).toBe('For some');
    expect(answerText({ type: 'text' }, undefined, 'fr', yesNo)).toBeNull();
  });

  it('maps refusals to message keys', () => {
    expect(communityErrorKey({ message: 'NOTE_REQUIRED' })).toBe('noteRequired');
    expect(communityErrorKey({ message: 'ALREADY_DECIDED' })).toBe('alreadyDecided');
    expect(communityErrorKey({ code: '42501', message: 'x' })).toBe('notAllowed');
    expect(communityErrorKey({ message: 'boom' })).toBe('tryAgain');
  });
});
