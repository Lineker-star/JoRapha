import { describe, expect, it } from 'vitest';

import { answerText, communityErrorKey, syncHealth } from './rules';

describe('community supervisor rules', () => {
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
