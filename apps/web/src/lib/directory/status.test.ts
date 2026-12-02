import { describe, expect, it } from 'vitest';

import { errorKey } from '../credentialing/rules';

import { type DirectoryStatus, directoryStatusSchema, isLate } from './status';

const now = Date.parse('2026-12-01T12:00:00Z');
const status: DirectoryStatus = {
  facility_count: 6,
  checked_at: '2026-12-01T11:56:00.123456+00:00',
  hold_id: null,
  hold_reason: null,
  hold_count: null,
  held_at: null,
  last_attempt_at: '2026-12-01T11:56:00.123456+00:00',
  drop_from: null,
  drop_to: null,
  dropped_at: null,
  left_places: [],
};

describe('directory status', () => {
  it('reads a database row', () => {
    expect(directoryStatusSchema.safeParse(status).success).toBe(true);
    expect(directoryStatusSchema.safeParse({ ...status, hold_reason: 'other' }).success).toBe(
      false,
    );
  });

  it('is late when the automatic update has stopped, also during a hold', () => {
    const old = '2026-12-01T11:00:00+00:00';
    expect(isLate(status, now)).toBe(false);
    expect(isLate({ ...status, hold_reason: 'empty', checked_at: old }, now)).toBe(false);
    expect(isLate({ ...status, hold_reason: 'empty', last_attempt_at: old }, now)).toBe(true);
    expect(isLate({ ...status, last_attempt_at: null }, now)).toBe(true);
    expect(isLate({ ...status, checked_at: null }, now)).toBe(true);
    expect(isLate({ ...status, checked_at: '2026-12-01T13:00:00+00:00' }, now)).toBe(true);
  });

  it('explains that the list has changed', () => {
    expect(errorKey({ code: '22023', message: 'DIRECTORY_CHANGED' })).toBe('directoryChanged');
    expect(errorKey({ code: '22023', message: 'NEW_CHECK_REQUIRED' })).toBe('newCheckRequired');
  });
});
