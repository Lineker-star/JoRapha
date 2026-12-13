import type { Messages } from '@jorapha/i18n';
import { z } from 'zod';

export const PROGRAMMES = [
  'general',
  'antenatal',
  'postnatal',
  'child',
  'vaccination',
  'chronic',
] as const;

export const followUpSchema = z.object({
  id: z.string(),
  programme: z.enum(PROGRAMMES),
  title: z.string(),
  instructions: z.string().nullable(),
  due_on: z.string(),
  status: z.enum(['planned', 'done', 'cancelled']),
  done_on: z.string().nullable(),
  closed_note: z.string().nullable(),
  created_at: z.string(),
  overdue: z.boolean(),
  practitioner_name: z.string().nullable(),
  organization_name: z.string().nullable(),
});
export type FollowUp = z.infer<typeof followUpSchema>;

export const followUpsSchema = z.object({ follow_ups: z.array(followUpSchema) });
export const worklistSchema = z.object({
  as_of: z.string(),
  follow_ups: z.array(
    followUpSchema.extend({ patient_name: z.string(), jorapha_id: z.string().nullable() }),
  ),
});

export type FollowUpError = keyof Messages['followUp']['errors'];

const CODES: Readonly<Record<string, FollowUpError>> = {
  NOT_ALLOWED: 'notAllowed',
  ROLE_NOT_BOOKABLE: 'notAllowed',
  ENCOUNTER_CLOSED: 'consultationClosed',
  IDENTITY_NOT_CONFIRMED: 'identity',
  INVALID: 'invalid',
  DATE_INVALID: 'date',
  REASON_REQUIRED: 'reason',
  ALREADY_CLOSED: 'alreadyClosed',
};

export function followUpErrorKey(error: { code?: string; message?: string }): FollowUpError {
  const known =
    error.message && Object.hasOwn(CODES, error.message) ? CODES[error.message] : undefined;
  return known ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}

/** A calendar day (YYYY-MM-DD) as an instant that falls on that day in Cameroon. */
export const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);
