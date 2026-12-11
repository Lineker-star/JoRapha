import { z } from 'zod';

/*
 * Prescriptions and referrals (Step 3.4, migration 0030). The database decides every write; these are the shapes it
 * returns and the steps the screens offer.
 */

export const ROUTES = [
  'oral',
  'iv',
  'im',
  'sc',
  'inhaled',
  'topical',
  'rectal',
  'vaginal',
  'other',
] as const;
export type Route = (typeof ROUTES)[number];

export const URGENCIES = ['routine', 'urgent', 'emergency'] as const;
export type Urgency = (typeof URGENCIES)[number];

export const REFERRAL_STATUSES = [
  'draft',
  'sent',
  'accepted',
  'declined',
  'appointment_booked',
  'attended',
  'outcome_recorded',
  'closed',
  'expired',
  'cancelled',
] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const REFERRAL_STEPS = [
  'send',
  'cancel',
  'close',
  'accept',
  'decline',
  'book',
  'attend',
  'outcome',
] as const;
export type ReferralStep = (typeof REFERRAL_STEPS)[number];

/** Steps that need a written note of at least 5 characters (the database refuses them otherwise). */
export const NOTE_REQUIRED: ReadonlySet<ReferralStep> = new Set(['cancel', 'decline', 'outcome']);

const REFERRER_STEPS: Record<string, ReferralStep[]> = {
  draft: ['send', 'cancel'],
  sent: ['cancel'],
  declined: ['close'],
  outcome_recorded: ['close'],
};
const RECEIVER_STEPS: Record<string, ReferralStep[]> = {
  sent: ['accept', 'decline'],
  accepted: ['book'],
  appointment_booked: ['attend'],
  attended: ['outcome'],
};

/**
 * The steps a side may take now, mirroring api.referral_step: the referrer sends, withdraws and closes; the receiving
 * facility accepts, declines, books and marks attendance. Clinical decisions need a clinician there: recording the
 * outcome, and declining an urgent or emergency referral.
 */
export function stepsFor(
  status: string,
  side: 'referrer' | 'receiver',
  clinician = false,
  urgency = 'routine',
): ReferralStep[] {
  const steps = (side === 'referrer' ? REFERRER_STEPS : RECEIVER_STEPS)[status] ?? [];
  return steps.filter(
    (s) =>
      (s !== 'outcome' || clinician) && (s !== 'decline' || clinician || urgency === 'routine'),
  );
}

/** Codes printed on prescriptions: 12 characters from A–Z and 2–9 without I, L, O, U (easy to read out and type). */
export function isVerificationCode(value: string): boolean {
  return /^[A-Z2-9]{12}$/.test(value);
}

/** Normalises what someone typed from a paper prescription (spaces, dashes, lower case). */
export function normaliseVerificationCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, '');
}

/** Groups of four for reading out: ABCD-EFGH-JKMN. */
export function formatVerificationCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

const code = z
  .object({ code: z.string(), display_fr: z.string(), display_en: z.string() })
  .nullable();

export const prescriptionSchema = z.object({
  id: z.string(),
  encounter_id: z.string(),
  code,
  dose: z.string(),
  route: z.string(),
  frequency: z.string(),
  duration_days: z.number(),
  quantity: z.number(),
  quantity_unit: z.string(),
  instructions: z.string().nullable(),
  allergy_override: z.boolean(),
  status: z.string(),
  valid: z.boolean(),
  valid_until: z.string(),
  status_reason: z.string().nullable(),
  verification_code: z.string(),
  prescriber: z.string().nullable(),
  mine: z.boolean(),
  created_at: z.string(),
});
export type Prescription = z.infer<typeof prescriptionSchema>;
export const prescriptionListSchema = z.array(prescriptionSchema);

const personSchema = z.object({
  family_name: z.string().nullable(),
  given_names: z.string().nullable(),
  birth_date: z.string().nullable(),
  birth_date_precision: z.string().nullable(),
  sex: z.string().nullable(),
  jorapha_id: z.string().nullable(),
});

export const printSchema = z.object({
  id: z.string(),
  code,
  dose: z.string(),
  route: z.string(),
  frequency: z.string(),
  duration_days: z.number(),
  quantity: z.number(),
  quantity_unit: z.string(),
  instructions: z.string().nullable(),
  status: z.string(),
  valid: z.boolean(),
  valid_until: z.string(),
  verification_code: z.string(),
  created_at: z.string(),
  prescriber: z.string().nullable(),
  organization: z.string().nullable(),
  patient: personSchema,
});
export type PrintablePrescription = z.infer<typeof printSchema>;

export const verifySchema = z.union([
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    valid: z.boolean(),
    status: z.string(),
    prescriber: z.string().nullable(),
    issued_on: z.string(),
    medicine: z.object({ display_fr: z.string(), display_en: z.string() }),
    quantity: z.number(),
    quantity_unit: z.string(),
  }),
]);
export type VerifyResult = z.infer<typeof verifySchema>;

export const staffReferralSchema = z.object({
  id: z.string(),
  status: z.string(),
  urgency: z.string(),
  reason: z.string(),
  clinical_summary: z.string().nullable(),
  patient_instructions: z.string().nullable(),
  from_organization: z.string().nullable(),
  to_organization: z.string().nullable(),
  referrer: z.string().nullable(),
  sent_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  status_changed_at: z.string(),
  decline_reason: z.string().nullable(),
  outcome: z.string().nullable(),
  created_at: z.string(),
  shows_clinical: z.boolean(),
  overdue: z.boolean(),
  can_record_outcome: z.boolean(),
  patient: personSchema,
});
export type StaffReferral = z.infer<typeof staffReferralSchema>;
export const staffReferralListSchema = z.array(staffReferralSchema);

export const patientReferralSchema = z.object({
  id: z.string(),
  status: z.string(),
  urgency: z.string(),
  reason: z.string(),
  patient_instructions: z.string().nullable(),
  from_organization: z.string().nullable(),
  to_organization: z.string().nullable(),
  referrer: z.string().nullable(),
  sent_at: z.string().nullable(),
  status_changed_at: z.string(),
  events: z.array(z.object({ to_status: z.string(), at: z.string() })),
});
export type PatientReferral = z.infer<typeof patientReferralSchema>;
export const patientReferralListSchema = z.array(patientReferralSchema);

export const reportSchema = z.object({
  incoming: z.record(z.string(), z.number()),
  outgoing: z.record(z.string(), z.number()),
  overdue: z.record(z.string(), z.number()),
  as_of: z.string(),
});
export type ReferralReport = z.infer<typeof reportSchema>;

export const allergyConflictSchema = z.array(
  z.object({
    allergen_code: z.string(),
    display_fr: z.string(),
    display_en: z.string(),
    criticality: z.string(),
  }),
);
export type AllergyConflict = z.infer<typeof allergyConflictSchema>[number];

/** Badge tone of a referral status: waiting is amber, refused or lapsed is red, finished is neutral. */
export function referralTone(
  status: string,
): 'brand' | 'warning' | 'danger' | 'neutral' | 'accent' {
  switch (status) {
    case 'sent':
    case 'draft':
      return 'warning';
    case 'declined':
    case 'expired':
      return 'danger';
    case 'accepted':
    case 'appointment_booked':
    case 'attended':
      return 'brand';
    case 'outcome_recorded':
      return 'accent';
    default:
      return 'neutral';
  }
}

export const PRESCRIPTION_STATUSES = [
  'active',
  'cancelled',
  'completed',
  'entered_in_error',
  'expired',
] as const;
export type PrescriptionStatus = (typeof PRESCRIPTION_STATUSES)[number];

function oneOf<T extends string>(list: readonly T[], value: string, fallback: T): T {
  return (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Values from the database narrowed to the labels the screens know (unknown values get a safe label). */
export const asRoute = (v: string): Route => oneOf(ROUTES, v, 'other');
// An unknown urgency shows as urgent, never as less urgent than it may be.
export const asUrgency = (v: string): Urgency => oneOf(URGENCIES, v, 'urgent');
export const asReferralStatus = (v: string): ReferralStatus => oneOf(REFERRAL_STATUSES, v, 'sent');
export const asPrescriptionStatus = (v: string): PrescriptionStatus =>
  oneOf(PRESCRIPTION_STATUSES, v, 'cancelled');
