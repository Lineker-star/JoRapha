import { describe, expect, it } from 'vitest';

import { IDLE_LOCK_MS, shouldLockOnReturn, unlockMethod } from './idleLock';

describe('CHW app lock', () => {
  it('locks after 5 minutes away, not before', () => {
    expect(shouldLockOnReturn(null, 1_000_000)).toBe(false);
    expect(shouldLockOnReturn(0, IDLE_LOCK_MS - 1)).toBe(false);
    expect(shouldLockOnReturn(0, IDLE_LOCK_MS)).toBe(true);
  });

  it('needs a screen lock on the phone', () => {
    expect(unlockMethod(0)).toBe('none');
    expect(unlockMethod(1)).toBe('device');
    expect(unlockMethod(3)).toBe('device');
  });
});
