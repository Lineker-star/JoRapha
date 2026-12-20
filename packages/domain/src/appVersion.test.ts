import { describe, expect, it } from 'vitest';

import { appVersionPolicySchema, isBelowMinimum, parseVersion } from './appVersion';

describe('minimum app version', () => {
  it('reads x.y.z versions', () => {
    expect(parseVersion('1.10.3')).toEqual([1, 10, 3]);
    expect(parseVersion('2.0.0-beta.1')).toEqual([2, 0, 0]);
    expect(parseVersion('1.2')).toBeNull();
    expect(parseVersion(null)).toBeNull();
  });

  it('compares numerically, part by part', () => {
    expect(isBelowMinimum('1.9.9', '1.10.0')).toBe(true);
    expect(isBelowMinimum('1.10.0', '1.10.0')).toBe(false);
    expect(isBelowMinimum('2.0.0', '1.10.0')).toBe(false);
    expect(isBelowMinimum('0.1.0', '0.0.0')).toBe(false);
  });

  it('never blocks on a version it cannot read', () => {
    expect(isBelowMinimum(undefined, '1.0.0')).toBe(false);
    expect(isBelowMinimum('1.0.0', 'latest')).toBe(false);
  });

  it('checks the server answer', () => {
    expect(
      appVersionPolicySchema.safeParse({ app: 'chw', minimum_version: '1.2.0', updated_at: 'x' })
        .success,
    ).toBe(true);
    expect(
      appVersionPolicySchema.safeParse({ app: 'web', minimum_version: '1.2.0', updated_at: 'x' })
        .success,
    ).toBe(false);
  });
});
