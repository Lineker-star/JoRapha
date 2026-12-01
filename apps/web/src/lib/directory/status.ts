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
});
export type DirectoryStatus = z.infer<typeof directoryStatusSchema>;

const LATE_AFTER_MS = 30 * 60_000;

/** No hold, but no recent update either: the job that runs every 5 minutes has probably stopped. */
export function isLate(status: DirectoryStatus, nowMs = Date.now()): boolean {
  if (status.hold_reason) return false;
  return !status.checked_at || !(nowMs - Date.parse(status.checked_at) < LATE_AFTER_MS);
}
