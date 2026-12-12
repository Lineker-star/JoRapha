import { describe, expect, it } from 'vitest';

import { messages } from './index';

interface Script {
  flatten(obj: object): Record<string, string>;
  unflatten(shape: object, flat: Record<string, string>): object;
  placeholders(text: string): string[];
  problems(source: Record<string, string>, flat: Record<string, unknown>, locale: string): string[];
}
const path = '../scripts/translations.mjs';
const { flatten, unflatten, placeholders, problems } = (await import(path)) as Script;

describe('translator export and import', () => {
  const source = flatten(messages.fr);

  it('finds no missing key, empty text or different placeholder in fr and en', () => {
    expect(problems(source, source, 'fr')).toEqual([]);
    expect(problems(source, flatten(messages.en), 'en')).toEqual([]);
  });

  it('gives back the same file after export and import', () => {
    expect(unflatten(messages.fr, flatten(messages.en))).toEqual(messages.en);
  });

  it('reads ICU arguments, also inside plural branches', () => {
    expect(placeholders('Payer {amount} FCFA le {date}')).toEqual(['amount', 'date']);
    expect(placeholders('{n, plural, one {# of {total}} other {none}}')).toEqual(['n', 'total']);
    expect(placeholders('{about, select, true {About} other {}}, {age}')).toEqual(['about', 'age']);
  });

  it('refuses what would break a screen', () => {
    const base = { 'a.b': 'Bonjour {name}', 'a.c': 'Oui' };
    expect(problems(base, { 'a.b': 'Hello', 'a.c': 'Yes' }, 'en')).toHaveLength(1);
    expect(problems(base, { 'a.b': 'Hello {name}', 'a.c': ' ' }, 'en')).toHaveLength(1);
    expect(problems(base, { 'a.b': 'Hello {name}' }, 'en')).toEqual(['en: missing a.c']);
    expect(problems(base, { ...base, 'a.d': 'x' }, 'en')).toEqual(['en: unknown key a.d']);
  });
});
