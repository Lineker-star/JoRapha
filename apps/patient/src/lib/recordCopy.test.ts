import { describe, expect, it } from 'vitest';

import { decodeCopy, encodeCopy } from './recordCopy';

const me = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const saved = new Date('2026-12-01T10:00:00Z');

describe('offline record copy', () => {
  it('returns the copy of this account with its date', () => {
    const json = encodeCopy(me, { name: 'Test' }, saved);
    expect(decodeCopy(json, me, new Date('2026-12-02T10:00:00Z'))).toEqual({
      data: { name: 'Test' },
      savedAt: saved,
    });
  });

  it('never shows another account its copy', () => {
    expect(decodeCopy(encodeCopy(me, {}, saved), other, saved)).toBeNull();
  });

  it('expires after 30 days', () => {
    const json = encodeCopy(me, {}, saved);
    expect(decodeCopy(json, me, new Date('2026-12-30T10:00:00Z'))).not.toBeNull();
    expect(decodeCopy(json, me, new Date('2027-01-01T10:00:01Z'))).toBeNull();
  });

  it('ignores damaged or future-dated copies', () => {
    expect(decodeCopy('{not json', me, saved)).toBeNull();
    expect(decodeCopy(null, me, saved)).toBeNull();
    expect(decodeCopy(encodeCopy(me, {}, new Date('2027-01-01T00:00:00Z')), me, saved)).toBeNull();
  });
});
