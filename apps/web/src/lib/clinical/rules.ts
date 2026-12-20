import { z } from 'zod';

/** Kinds of chart entry recorded through api.record_clinical_entry (migration 0029). */
export const ENTRY_KINDS = [
  'observation',
  'condition',
  'allergy',
  'medication',
  'immunization',
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** Governed code list used by each kind (content.code_system). */
export const CODE_SYSTEM: Record<EntryKind, string> = {
  observation: 'jorapha-obs',
  condition: 'icd10',
  allergy: 'jorapha-allergen',
  medication: 'jorapha-eml',
  immunization: 'jorapha-vaccine',
};

export const IDENTITY_METHODS = [
  'photo_id',
  'jorapha_id_and_birth_date',
  'known_to_clinician',
  'caregiver_confirmed',
  'video_visual',
] as const;
export type IdentityMethod = (typeof IDENTITY_METHODS)[number];

export const CRITICALITIES = ['high', 'low', 'unable_to_assess'] as const;
export const VERIFICATION = ['confirmed', 'provisional', 'differential', 'unconfirmed'] as const;

const CODES = {
  NOT_ALLOWED: 'notAllowed',
  ROLE_NOT_BOOKABLE: 'roleNotBookable',
  ENCOUNTER_CLOSED: 'encounterClosed',
  IDENTITY_NOT_CONFIRMED: 'identityNotConfirmed',
  METHOD_INVALID: 'invalid',
  KIND_INVALID: 'invalid',
  INVALID: 'invalid',
  VALUE_INVALID: 'valueInvalid',
  VALUE_OUT_OF_RANGE: 'valueOutOfRange',
  CODE_INVALID: 'codeInvalid',
  REASON_REQUIRED: 'reasonRequired',
  ALREADY_AMENDED: 'alreadyAmended',
  NOT_SIGNED: 'notSigned',
  SIGNED_NOTE_IMMUTABLE: 'signedNoteImmutable',
  ID_EXISTS: 'tryAgain',
  PATH_INVALID: 'invalid',
  FILE_MISSING: 'invalid',
  ALLERGY_CONFLICT: 'allergyConflict',
  DESTINATION_INVALID: 'destinationInvalid',
  CONSENT_REQUIRED: 'consentRequired',
  NOT_NOW: 'notNow',
  APPOINTMENT_INVALID: 'appointmentInvalid',
} as const;

export type ClinicalError =
  | (typeof CODES)[keyof typeof CODES]
  | 'rateLimited'
  /** A matching allergy whose details could not be read: still blocked. */
  | 'allergyConflictUnlisted';

function isCode(value: string): value is keyof typeof CODES {
  return Object.hasOwn(CODES, value);
}

/** Database error -> translation key under clinical.errors. */
export function clinicalErrorKey(error: { code?: string; message?: string }): ClinicalError {
  if (error.message && isCode(error.message)) return CODES[error.message];
  if (error.code === '42501') return 'notAllowed';
  if (error.code === 'PT429') return 'rateLimited';
  return 'tryAgain';
}

/** Age in whole years on a calendar date (UTC), or null when the birth date is unknown or only estimated loosely. */
export function ageInYears(
  birthDate: string | null | undefined,
  precision: string | null | undefined,
  today: Date = new Date(),
): number | null {
  if (!birthDate || !precision || precision === 'unknown') return null;
  const born = new Date(`${birthDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return null;
  let age = today.getUTCFullYear() - born.getUTCFullYear();
  if (precision === 'exact' || precision === 'year_month') {
    const beforeBirthday =
      today.getUTCMonth() < born.getUTCMonth() ||
      (precision === 'exact' &&
        today.getUTCMonth() === born.getUTCMonth() &&
        today.getUTCDate() < born.getUTCDate());
    if (beforeBirthday) age -= 1;
  }
  return age < 0 ? null : age;
}

/** Whether a chart age is approximate (birth date known only to the month, the year, or estimated). */
export function ageIsApproximate(precision: string | null | undefined): boolean {
  return precision === 'year_month' || precision === 'year' || precision === 'estimated';
}

export type AgeLabel =
  { unit: 'years' | 'months' | 'weeks'; value: number; approximate: boolean } | { unit: 'unknown' };

const DAY = 86_400_000;

/**
 * The age shown on the patient banner: weeks under 2 months and months under 2 years (an infant is never "0 years"),
 * years after that. Weeks and months need an exact birth date (months also accept month precision).
 */
export function ageLabel(
  birthDate: string | null | undefined,
  precision: string | null | undefined,
  today: Date = new Date(),
): AgeLabel {
  const years = ageInYears(birthDate, precision, today);
  if (years === null || !birthDate) return { unit: 'unknown' };
  const approximate = ageIsApproximate(precision);
  if (years >= 2 || (precision !== 'exact' && precision !== 'year_month')) {
    return { unit: 'years', value: years, approximate };
  }
  const born = new Date(`${birthDate.slice(0, 10)}T00:00:00Z`);
  let months =
    (today.getUTCFullYear() - born.getUTCFullYear()) * 12 +
    today.getUTCMonth() -
    born.getUTCMonth();
  if (precision === 'exact' && today.getUTCDate() < born.getUTCDate()) months -= 1;
  if (precision === 'exact' && months < 2) {
    return {
      unit: 'weeks',
      value: Math.max(0, Math.floor((today.getTime() - born.getTime()) / (7 * DAY))),
      approximate,
    };
  }
  return { unit: 'months', value: Math.max(0, months), approximate };
}

const code = z
  .object({ code: z.string(), display_fr: z.string(), display_en: z.string() })
  .nullable();

const entryBase = {
  id: z.string(),
  code,
  note: z.string().nullable().optional(),
  recorded_by: z.string().nullable().optional(),
};

export const chartSchema = z.object({
  viewer: z.enum(['patient', 'caregiver', 'clinician']),
  patient: z.object({
    patient_id: z.string(),
    jorapha_id: z.string().nullable(),
    family_name: z.string().nullable(),
    given_names: z.string().nullable(),
    birth_date: z.string().nullable(),
    birth_date_precision: z.string().nullable(),
    sex: z.string().nullable(),
  }),
  allergies: z.array(
    z.object({
      ...entryBase,
      criticality: z.string(),
      clinical_status: z.string(),
      verification_status: z.string(),
      reaction: z.string().nullable(),
      recorded_at: z.string(),
    }),
  ),
  conditions: z.array(
    z.object({
      ...entryBase,
      clinical_status: z.string(),
      verification_status: z.string(),
      onset_date: z.string().nullable(),
      recorded_at: z.string(),
    }),
  ),
  medications: z.array(
    z.object({
      ...entryBase,
      status: z.string(),
      dosage_text: z.string().nullable(),
      effective_start: z.string().nullable(),
      effective_end: z.string().nullable(),
      recorded_at: z.string(),
    }),
  ),
  observations: z.array(
    z.object({
      ...entryBase,
      value_quantity: z.number().nullable(),
      value_result: z.string().nullable(),
      unit: z.string().nullable(),
      effective_time: z.string(),
    }),
  ),
  immunizations: z.array(
    z.object({
      ...entryBase,
      status: z.string(),
      occurrence_date: z.string().nullable(),
      dose_number: z.number().nullable(),
    }),
  ),
  documents: z.array(
    z.object({
      ...entryBase,
      title: z.string().nullable(),
      content_type: z.string().nullable(),
      recorded_at: z.string(),
    }),
  ),
  encounters: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      started_at: z.string(),
      ended_at: z.string().nullable(),
      clinician: z.string().nullable(),
      organization: z.string().nullable(),
      identity_method: z.string().nullable(),
      notes: z.array(
        z.object({
          id: z.string(),
          status: z.enum(['draft', 'signed']),
          body: z.string(),
          signed_at: z.string().nullable(),
          amends_id: z.string().nullable(),
          author: z.string().nullable(),
          entered_in_error: z.boolean(),
          amended_by: z.string().nullable(),
        }),
      ),
    }),
  ),
  amendments: z.array(
    z.object({
      id: z.string(),
      entity_table: z.string(),
      target_id: z.string(),
      replacement_id: z.string().nullable(),
      kind: z.enum(['correction', 'entered_in_error']),
      reason: z.string(),
      author: z.string().nullable(),
      at: z.string(),
      target: z
        .object({
          code: code.optional(),
          value_quantity: z.number().nullable().optional(),
          unit: z.string().nullable().optional(),
          value_result: z.string().nullable().optional(),
          body: z.string().optional(),
        })
        .nullable()
        .optional(),
    }),
  ),
});
export type Chart = z.infer<typeof chartSchema>;

export const contextSchema = z.object({
  encounter_id: z.string(),
  patient_id: z.string(),
  status: z.enum(['in_progress', 'finished', 'entered_in_error']),
  started_at: z.string(),
  ended_at: z.string().nullable(),
  identity_method: z.string().nullable(),
  open: z.boolean(),
  mfa: z.boolean(),
});
export type EncounterContext = z.infer<typeof contextSchema>;

/** The display text of a code in the reader's language. */
export function codeText(c: Chart['conditions'][number]['code'], locale: string): string {
  if (!c) return '';
  return locale === 'fr' ? c.display_fr : c.display_en;
}

/** Notes shown in an encounter: the latest version of each, with the versions it replaced. */
export function noteVersions(
  notes: Chart['encounters'][number]['notes'],
  allNotes: Chart['encounters'][number]['notes'] = notes,
) {
  // Versions are linked across consultations: a note corrected later, elsewhere, is no longer current here.
  const byId = new Map(allNotes.map((n) => [n.id, n]));
  const current = notes.filter((n) => !n.amended_by || !byId.has(n.amended_by));
  return current.map((n) => {
    const history: typeof notes = [];
    let previous = n.amends_id ? byId.get(n.amends_id) : undefined;
    while (previous) {
      history.push(previous);
      previous = previous.amends_id ? byId.get(previous.amends_id) : undefined;
    }
    return { note: n, history };
  });
}

/**
 * The clinician's consultations: the one in progress first, then the most recent start, then the appointment id, so
 * the list never changes order between two loads of the same data.
 */
export function byConsultationOrder(
  a: { status: string; starts_at: string; appointment_id: string },
  b: { status: string; starts_at: string; appointment_id: string },
): number {
  const rank = (r: { status: string }) => (r.status === 'in_progress' ? 0 : 1);
  return (
    rank(a) - rank(b) ||
    b.starts_at.localeCompare(a.starts_at) ||
    a.appointment_id.localeCompare(b.appointment_id)
  );
}
