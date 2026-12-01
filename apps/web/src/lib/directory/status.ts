import { FACILITY_TYPES, SERVICE_TYPES } from '@jorapha/domain';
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
  /** Places that left the list in the last 48 hours and are not back. */
  left_places: z.array(z.object({ id: z.guid(), name: z.string(), left_at: timestamp })),
});

export const CHECK_SOURCES = ['site_visit', 'phone_call', 'facility_declaration'] as const;

/** One row of api.directory_places. details_version covers everything in details. */
export const directoryPlaceSchema = z.object({
  location_id: z.guid(),
  details: z.object({
    name: z.string(),
    organization: z.string(),
    // A place of another kind is never listed, but an admin can still find it.
    kind: z.enum(FACILITY_TYPES).nullable().catch(null),
    address: z.string().nullable(),
    town: z.string().nullable(),
    region: z.string().nullable(),
    phone: z.string().nullable(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
    services: z.array(z.enum(SERVICE_TYPES)),
    checked_at: timestamp.nullable(),
    check_source: z.enum(CHECK_SOURCES).nullable(),
    checked_by: z.guid().nullable(),
  }),
  details_version: z.string().regex(/^[0-9a-f]{32}$/),
  published_name: z.string().nullable(),
  listed: z.boolean(),
  on_phones: z.boolean(),
  removal_id: z.guid().nullable(),
  removed_at: timestamp.nullable(),
  can_restore: z.boolean(),
  history: z.array(
    z.object({
      action: z.enum(['remove', 'restore']),
      reason: z.string(),
      acted_by: z.guid(),
      acted_at: timestamp,
    }),
  ),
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
