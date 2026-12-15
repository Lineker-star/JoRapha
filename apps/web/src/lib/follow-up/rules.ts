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
  closed_at: z.string().nullable(),
  closed_by_name: z.string().nullable(),
  correction_reason: z.string().nullable(),
  /** A later entry takes the place of this one: it was closed by mistake. */
  corrected: z.boolean(),
  created_at: z.string(),
  overdue: z.boolean(),
  practitioner_name: z.string().nullable(),
  organization_name: z.string().nullable(),
});
export type FollowUp = z.infer<typeof followUpSchema>;

export const followUpsSchema = z.object({ follow_ups: z.array(followUpSchema) });
export const patientPlanSchema = followUpsSchema.extend({
  /** Does anybody on the patient side receive reminders? */
  reminders: z.boolean(),
});
const worklistRow = followUpSchema.extend({
  patient_name: z.string(),
  jorapha_id: z.string().nullable(),
  birth_year: z.number().nullable(),
});
export const worklistSchema = z.object({
  as_of: z.string(),
  follow_ups: z.array(worklistRow),
  closed: z.array(worklistRow),
  /** Open visits of patients who no longer share their record. */
  hidden: z.number(),
  more: z.boolean(),
});
export const unassignedSchema = z.object({
  follow_ups: z.array(
    z.object({
      id: z.string(),
      due_on: z.string(),
      overdue: z.boolean(),
      jorapha_id: z.string().nullable(),
      practitioner_name: z.string().nullable(),
    }),
  ),
  hidden: z.number(),
  more: z.boolean(),
  clinicians: z.array(z.object({ role_id: z.string(), name: z.string().nullable() })),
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
  NOT_CLOSED: 'alreadyClosed',
  ALREADY_CORRECTED: 'alreadyClosed',
  ALREADY_ASSIGNED: 'alreadyAssigned',
  SELF_ASSIGNMENT: 'selfAssignment',
  OTHER_CLINICIAN_NEEDED: 'otherClinician',
  NOT_SHARED: 'notShared',
  ID_EXISTS: 'alreadySaved',
};

export function followUpErrorKey(error: { code?: string; message?: string }): FollowUpError {
  const known =
    error.message && Object.hasOwn(CODES, error.message) ? CODES[error.message] : undefined;
  return known ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}

/** A calendar day (YYYY-MM-DD) as an instant that falls on that day in Cameroon. */
export const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);
