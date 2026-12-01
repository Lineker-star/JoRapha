import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });

/** One row of api.directory_status. */
export const directoryStatusSchema = z.object({
  facility_count: z.number().int(),
  checked_at: timestamp.nullable(),
  hold_id: z.guid().nullable(),
  hold_reason: z.enum(['empty', 'too_many']).nullable(),
  hold_count: z.number().int().nullable(),
  held_at: timestamp.nullable(),
  last_attempt_at: timestamp.nullable(),
});
export type DirectoryStatus = z.infer<typeof directoryStatusSchema>;

const LATE_AFTER_MS = 30 * 60_000;

/**
 * No recent attempt, also during a hold: the job that runs every 5 minutes has stopped or fails. A list dated in the
 * future means that a server clock was wrong, and publishing stops until someone corrects it.
 */
export function isLate(status: DirectoryStatus, nowMs = Date.now()): boolean {
  if (!status.last_attempt_at || !status.checked_at) return true;
  return (
    !(nowMs - Date.parse(status.last_attempt_at) < LATE_AFTER_MS) ||
    Date.parse(status.checked_at) > nowMs + 5 * 60_000
  );
}
