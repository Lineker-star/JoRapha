/**
 * JoRapha ID: "JR-XXXX-XXXX-C". Eight random characters and a Luhn mod 32 check character, over an alphabet
 * without 0, 1, I and O (easily confused). Mirrors private.jorapha_check_char in migration 0023. The ID only
 * identifies a record: knowing it never gives access to anything.
 */
export const JORAPHA_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const PATTERN = /^JR-([2-9A-HJ-NP-Z]{4})-([2-9A-HJ-NP-Z]{4})-([2-9A-HJ-NP-Z])$/;

/** Luhn mod 32 check character of the eight-character body, or null if a character is not in the alphabet. */
export function joraphaCheckChar(body: string): string | null {
  let sum = 0;
  let factor = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    const code = JORAPHA_ALPHABET.indexOf(body.charAt(i));
    if (code < 0) return null;
    let addend = factor * code;
    addend = Math.floor(addend / 32) + (addend % 32);
    sum += addend;
    factor = factor === 2 ? 1 : 2;
  }
  return JORAPHA_ALPHABET.charAt((32 - (sum % 32)) % 32);
}

/** Normalizes what a person typed (spaces, lower case, missing dashes) to "JR-XXXX-XXXX-C", or null. */
export function normalizeJoraphaId(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s-]/g, '');
  const match = /^JR([2-9A-HJ-NP-Z]{8})([2-9A-HJ-NP-Z])$/.exec(compact);
  if (!match) return null;
  const body = match[1] ?? '';
  const id = `JR-${body.slice(0, 4)}-${body.slice(4)}-${match[2] ?? ''}`;
  return isValidJoraphaId(id) ? id : null;
}

/** True when the format and the check character are right. */
export function isValidJoraphaId(id: string): boolean {
  const match = PATTERN.exec(id);
  if (!match) return false;
  return joraphaCheckChar(`${match[1] ?? ''}${match[2] ?? ''}`) === match[3];
}
