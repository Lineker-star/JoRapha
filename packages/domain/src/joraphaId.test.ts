import { describe, expect, it } from 'vitest';

import {
  isValidJoraphaId,
  JORAPHA_ALPHABET,
  joraphaCheckChar,
  normalizeJoraphaId,
} from './joraphaId';

const withCheck = (body: string) =>
  `JR-${body.slice(0, 4)}-${body.slice(4)}-${joraphaCheckChar(body) ?? ''}`;
/** The same check character with another body: what a typing mistake looks like. */
const mistyped = (body: string, typed: string) =>
  `JR-${typed.slice(0, 4)}-${typed.slice(4)}-${joraphaCheckChar(body) ?? ''}`;

describe('JoRapha ID', () => {
  it('uses 32 characters without 0, 1, I and O', () => {
    expect(JORAPHA_ALPHABET).toHaveLength(32);
    expect(new Set(JORAPHA_ALPHABET).size).toBe(32);
    expect(JORAPHA_ALPHABET).not.toMatch(/[01IO]/);
  });

  it('accepts an ID with the right check character', () => {
    expect(isValidJoraphaId(withCheck('ABCD2345'))).toBe(true);
    expect(isValidJoraphaId(withCheck('ZZZZ2222'))).toBe(true);
  });

  it('detects every single wrong character', () => {
    const body = 'K7M3PQ9X';
    for (let i = 0; i < body.length; i++) {
      for (const c of JORAPHA_ALPHABET) {
        if (c === body[i]) continue;
        const changed = body.slice(0, i) + c + body.slice(i + 1);
        expect(`${changed}:${String(isValidJoraphaId(mistyped(body, changed)))}`).toBe(
          `${changed}:false`,
        );
      }
    }
  });

  it('detects swapped neighbours', () => {
    const body = 'K7M3PQ9X';
    for (let i = 0; i < body.length - 1; i++) {
      const swapped = body.slice(0, i) + body[i + 1] + body[i] + body.slice(i + 2);
      if (swapped !== body) expect(isValidJoraphaId(mistyped(body, swapped))).toBe(false);
    }
  });

  it('normalizes what a person typed', () => {
    const id = withCheck('ABCD2345');
    expect(normalizeJoraphaId(id.toLowerCase().replace(/-/g, ' '))).toBe(id);
    expect(normalizeJoraphaId(id.replace(/-/g, ''))).toBe(id);
    expect(normalizeJoraphaId('JR-ABCD-2345-0')).toBeNull();
    expect(normalizeJoraphaId('not an id')).toBeNull();
  });
});
