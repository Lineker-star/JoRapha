import { describe, expect, it } from 'vitest';

import { messages } from './index';

function strings(node: unknown, path: string[] = []): [string, string][] {
  if (typeof node === 'string') return [[path.join('.'), node]];
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) => strings(value, [...path, key]));
  }
  return [];
}

// Safety case 2.2 (docs/clinical/safety-cases.md): there is no stored "no known allergies" state, so no screen may say
// so. "Nothing recorded" must never read as "none". This guards the UI strings only; it does not set any wording.
const NO_KNOWN_ALLERGIES = [
  /no known (drug )?allerg/i,
  /\bNKD?A\b/,
  /\bnot allergic\b/i,
  /aucune allergie connue/i,
  /pas d[’']allergie connue/i,
  /\bpas allergique\b/i,
];

describe('allergy wording (safety case 2.2)', () => {
  it.each(['fr', 'en'] as const)('no %s string claims the patient has no allergies', (locale) => {
    const offending = strings(messages[locale]).filter(([, text]) =>
      NO_KNOWN_ALLERGIES.some((pattern) => pattern.test(text)),
    );
    expect(offending).toEqual([]);
  });

  it('catches the wording it guards against', () => {
    expect(NO_KNOWN_ALLERGIES.some((p) => p.test('No known allergies'))).toBe(true);
    expect(NO_KNOWN_ALLERGIES.some((p) => p.test('Aucune allergie connue'))).toBe(true);
    expect(NO_KNOWN_ALLERGIES.some((p) => p.test('Allergies : aucune enregistrée'))).toBe(false);
  });
});
