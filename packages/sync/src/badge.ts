import type { LocalSyncState } from './protocol';

/**
 * What every screen shows for a record's sync state (OFF-006, RULE-03). One rule for both apps: never "received"
 * before the server said so, and a pending item always says it is only on this phone.
 */
export const SYNC_BADGES: Record<
  LocalSyncState,
  { labelKey: string; tone: 'neutral' | 'info' | 'ok' | 'warning' | 'danger' }
> = {
  pending: { labelKey: 'sync.label.savedLocally', tone: 'warning' },
  syncing: { labelKey: 'sync.state.syncing', tone: 'info' },
  synced: { labelKey: 'sync.state.synced', tone: 'ok' },
  rejected: { labelKey: 'sync.state.rejected', tone: 'danger' },
  conflict: { labelKey: 'sync.state.conflict', tone: 'warning' },
};

export function syncBadge(state: string | null | undefined) {
  return SYNC_BADGES[(state ?? 'pending') as LocalSyncState] ?? SYNC_BADGES.pending;
}

/** "Last synced" wording: never, minutes, hours or days ago (the caller formats the exact time). */
export function lastSyncedAge(
  at: Date | null,
  now: Date,
): { key: 'never' | 'justNow' | 'minutes' | 'hours' | 'days'; count: number } {
  if (!at) return { key: 'never', count: 0 };
  const minutes = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 1) return { key: 'justNow', count: 0 };
  if (minutes < 60) return { key: 'minutes', count: minutes };
  if (minutes < 48 * 60) return { key: 'hours', count: Math.floor(minutes / 60) };
  return { key: 'days', count: Math.floor(minutes / 1440) };
}

/** Local data classes and how long each may stay on a phone (TA §7.1; DRAFT values for the privacy review). */
export const RETENTION_DAYS = {
  /** Own record snapshot in the patient app (read-only copy). */
  patientRecordCopy: 30,
  /** A CHW's conflicting change kept until a supervisor resolves it. */
  conflictCopy: 30,
} as const;

export function isExpired(savedAt: Date, days: number, now: Date): boolean {
  return now.getTime() - savedAt.getTime() > days * 86_400_000;
}
