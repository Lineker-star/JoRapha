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
  drop_from: z.number().int().nullable(),
  drop_to: z.number().int().nullable(),
  dropped_at: timestamp.nullable(),
});

/** One row of api.directory_places. */
export const directoryPlaceSchema = z.object({
  location_id: z.guid(),
  name: z.string(),
  organization_name: z.string(),
  town: z.string().nullable(),
  listed: z.boolean(),
  on_phones: z.boolean(),
  removal_id: z.guid().nullable(),
  removed_at: timestamp.nullable(),
  can_restore: z.boolean(),
  total: z.number().int(),
});
export type DirectoryPlace = z.infer<typeof directoryPlaceSchema>;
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
