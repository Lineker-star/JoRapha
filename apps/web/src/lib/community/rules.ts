import type { FormField } from '@jorapha/domain';
import { z } from 'zod';

/* Supervisor and admin screens for community health (Step 4.3, migration 0034). */

export const REVIEW_STATUSES = ['submitted', 'approved', 'follow_up'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

const field = z
  .object({
    key: z.string(),
    type: z.enum(['number', 'boolean', 'choice', 'text']),
    label_fr: z.string(),
    label_en: z.string(),
    unit: z.string().optional(),
    choices: z
      .array(z.object({ value: z.string(), label_fr: z.string(), label_en: z.string() }))
      .optional(),
  })
  .passthrough();

export const overviewSchema = z.object({
  as_of: z.string(),
  chws: z.array(
    z.object({
      assignment_id: z.guid(),
      chw_user_id: z.guid(),
      chw_name: z.string().nullable(),
      catchment_id: z.guid(),
      catchment: z.string(),
      activities: z.array(z.string()),
      last_sync_at: z.string().nullable(),
      to_review: z.number(),
      danger_to_review: z.number(),
      refused_7d: z.number(),
    }),
  ),
  activity_types: z.array(
    z.object({ code: z.string(), label_fr: z.string(), label_en: z.string() }),
  ),
});
export type Overview = z.infer<typeof overviewSchema>;

export const visitSchema = z.object({
  id: z.guid(),
  household_id: z.guid(),
  household: z.string().nullable(),
  village: z.string().nullable(),
  catchment: z.string(),
  chw_name: z.string().nullable(),
  activity_code: z.string(),
  form: z.object({
    code: z.string(),
    version: z.number(),
    title_fr: z.string(),
    title_en: z.string(),
    fields: z.array(field),
  }),
  answers: z.record(z.string(), z.unknown()),
  danger_signs: z.array(z.string()),
  referral_requested: z.boolean(),
  referral_facility: z.string().nullable(),
  visited_at: z.string().nullable(),
  received_at: z.string(),
  review_status: z.enum(REVIEW_STATUSES),
  review_note: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  reviews: z
    .array(
      z.object({
        decision: z.enum(['approved', 'follow_up']),
        note: z.string().nullable(),
        at: z.string(),
        by: z.string().nullable(),
      }),
    )
    .default([]),
});
export type Visit = z.infer<typeof visitSchema>;
export const visitsSchema = z.object({
  as_of: z.string(),
  visits: z.array(visitSchema),
  total: z.number().default(0),
  has_more: z.boolean().default(false),
});

/** A short household reference, so two households with the same head's name are told apart. */
export function shortRef(id: string): string {
  return id.replace(/-/g, '').slice(-6).toUpperCase();
}

/**
 * The visit time comes from the phone's clock and is kept as sent. It cannot be right when it is after the server
 * received the visit (beyond a small margin), or months before it: the reviewer is told to check the phone's clock
 * rather than trust that date. No flag does not mean the time was checked: a phone a few hours or days slow looks
 * the same as a visit that waited offline.
 */
export function phoneClockLooksWrong(visitedAt: string | null, receivedAt: string): boolean {
  if (!visitedAt) return false;
  const visited = Date.parse(visitedAt);
  const received = Date.parse(receivedAt);
  if (Number.isNaN(visited) || Number.isNaN(received)) return true;
  return visited > received + 10 * 60_000 || visited < received - 90 * 86_400_000;
}

/** Sync health of a CHW from the last sync of their phones (thresholds DRAFT, for the programme). */
export function syncHealth(
  lastSyncAt: string | null,
  now: Date,
): 'never' | 'ok' | 'late' | 'stale' {
  if (!lastSyncAt) return 'never';
  const hours = (now.getTime() - new Date(lastSyncAt).getTime()) / 3_600_000;
  if (hours <= 24) return 'ok';
  if (hours <= 72) return 'late';
  return 'stale';
}

/** An answer as text for the reviewer, with the form's labels; null for unanswered. */
export function answerText(
  f: {
    type: FormField['type'];
    unit?: string | undefined;
    choices?: FormField['choices'] | undefined;
  },
  value: unknown,
  locale: 'fr' | 'en',
  yesNo: { yes: string; no: string },
): string | null {
  if (value === undefined || value === null) return null;
  if (f.type === 'boolean') return value === true ? yesNo.yes : yesNo.no;
  if (f.type === 'choice') {
    const c = (f.choices ?? []).find((choice) => choice.value === value);
    return c ? (locale === 'fr' ? c.label_fr : c.label_en) : String(value);
  }
  if (f.type === 'number') return f.unit ? `${String(value)} ${f.unit}` : String(value);
  return String(value);
}

export const ACTION_ERRORS = [
  'notAllowed',
  'noteRequired',
  'alreadyDecided',
  'referenceRequired',
  'formNotApproved',
  'tryAgain',
] as const;
export type CommunityError = (typeof ACTION_ERRORS)[number];

export function communityErrorKey(error: { code?: string; message?: string }): CommunityError {
  switch (error.message) {
    case 'NOTE_REQUIRED':
      return 'noteRequired';
    case 'ALREADY_DECIDED':
      return 'alreadyDecided';
    case 'REFERENCE_REQUIRED':
      return 'referenceRequired';
    case 'FORM_NOT_APPROVED':
    case 'ACTIVITY_NOT_APPROVED':
      return 'formNotApproved';
    case 'NOT_ALLOWED':
      return 'notAllowed';
    default:
      return error.code === '42501' ? 'notAllowed' : 'tryAgain';
  }
}
