import { describe, expect, it } from 'vitest';

import { isExpired, lastSyncedAge, RETENTION_DAYS, syncBadge } from './badge';

describe('sync badges', () => {
  it('says "saved on this phone – not yet sent" for pending and unknown states', () => {
    expect(syncBadge('pending').labelKey).toBe('sync.label.savedLocally');
    expect(syncBadge(null).labelKey).toBe('sync.label.savedLocally');
    expect(syncBadge('received').labelKey).toBe('sync.label.savedLocally');
    expect(syncBadge('synced').tone).toBe('ok');
    expect(syncBadge('conflict').tone).toBe('warning');
  });

  it('describes the last sync', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    expect(lastSyncedAge(null, now).key).toBe('never');
    expect(lastSyncedAge(new Date('2026-12-11T11:59:40Z'), now).key).toBe('justNow');
    expect(lastSyncedAge(new Date('2026-12-11T11:15:00Z'), now)).toEqual({
      key: 'minutes',
      count: 45,
    });
    expect(lastSyncedAge(new Date('2026-12-10T12:00:00Z'), now)).toEqual({
      key: 'hours',
      count: 24,
    });
    expect(lastSyncedAge(new Date('2026-12-01T12:00:00Z'), now)).toEqual({
      key: 'days',
      count: 10,
    });
  });

  it('expires local copies after their retention', () => {
    const now = new Date('2026-12-31T00:00:00Z');
    expect(isExpired(new Date('2026-12-02T00:00:00Z'), RETENTION_DAYS.patientRecordCopy, now)).toBe(
      false,
    );
    expect(isExpired(new Date('2026-11-30T00:00:00Z'), RETENTION_DAYS.patientRecordCopy, now)).toBe(
      true,
    );
  });
});
