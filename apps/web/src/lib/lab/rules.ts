import { z } from 'zod';

/* Laboratory screens (Step 5.1, migration 0037). The database decides who sees what; these only shape and label. */

export const LAB_STATUSES = [
  'requested',
  'collected',
  'received',
  'processing',
  'resulted',
  'released',
  'reviewed',
  'rejected',
  'cancelled',
] as const;
export type LabStatus = (typeof LAB_STATUSES)[number];
export const FLAGS = ['normal', 'low', 'high', 'critical', 'abnormal'] as const;
export const SPECIMEN_TYPES = ['blood', 'urine', 'stool', 'sputum', 'swab', 'other'] as const;

const result = z.object({
  code: z.string(),
  label: z.string(),
  value: z.string(),
  unit: z.string().nullable(),
  reference_range: z.string().nullable(),
  flag: z.enum(FLAGS).nullable(),
  corrected: z.boolean(),
  entered_at: z.string(),
});
export type LabResult = z.infer<typeof result>;

const person = z.object({
  family_name: z.string().nullable(),
  given_names: z.string().nullable(),
  birth_date: z.string().nullable(),
  birth_date_precision: z.string().nullable(),
  sex: z.string().nullable().default(null),
  jorapha_id: z.string().nullable(),
});

export const requestSchema = z.object({
  id: z.guid(),
  status: z.enum(LAB_STATUSES),
  priority: z.enum(['routine', 'urgent']),
  clinical_note: z.string().nullable(),
  created_at: z.string(),
  rejection_reason: z.string().nullable(),
  released_at: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  review_note: z.string().nullable(),
  encounter_id: z.guid(),
  // Since 0053; absent from an older answer.
  corrected_at: z.string().nullable().optional(),
  correction_reason: z.string().nullable().optional(),
  test: z.object({
    code: z.string(),
    name_fr: z.string(),
    name_en: z.string(),
    specimen_type: z.enum(SPECIMEN_TYPES),
    sensitive: z.boolean(),
  }),
  lab: z.string().nullable(),
  label_code: z.string().nullable(),
  results: z.array(result).nullable(),
  documents: z.array(z.string()).nullable(),
  patient: person.optional(),
  can_release: z.boolean().optional(),
  waiting_review: z.boolean().optional(),
});
export type LabRequest = z.infer<typeof requestSchema>;
export const requestsSchema = z.object({ requests: z.array(requestSchema) });
export const worklistSchema = z.object({ as_of: z.string(), requests: z.array(requestSchema) });

export const optionSchema = z.object({
  id: z.guid(),
  lab_id: z.guid(),
  lab: z.string(),
  code: z.string(),
  name_fr: z.string(),
  name_en: z.string(),
  specimen_type: z.enum(SPECIMEN_TYPES),
  price_xaf: z.number().nullable(),
  price_updated_at: z.string().nullable(),
});
export type LabOption = z.infer<typeof optionSchema>;

export const laboratorySchema = z.object({
  id: z.guid(),
  name: z.string(),
  is_staff: z.boolean(),
  is_validator: z.boolean(),
  is_admin: z.boolean(),
});
export type Laboratory = z.infer<typeof laboratorySchema>;

/** The next steps lab staff may take from a status (the database checks again). */
export function labSteps(status: LabStatus): ('received' | 'processing' | 'rejected')[] {
  switch (status) {
    case 'requested':
    case 'collected':
      return ['received', 'rejected'];
    case 'received':
      return ['processing', 'rejected'];
    case 'processing':
      return ['rejected'];
    default:
      return [];
  }
}

/** A released result is corrected with a reason (0053); it must then be released again. */
export function canCorrect(status: LabStatus): boolean {
  return status === 'released' || status === 'reviewed';
}

export function canEnterResults(status: LabStatus): boolean {
  return status === 'received' || status === 'processing' || status === 'resulted';
}

export function statusTone(status: LabStatus): 'brand' | 'warning' | 'danger' | 'neutral' {
  if (status === 'released' || status === 'reviewed') return 'brand';
  if (status === 'rejected' || status === 'cancelled') return 'danger';
  if (status === 'resulted') return 'warning';
  return 'neutral';
}

export function flagTone(flag: LabResult['flag']): 'danger' | 'warning' | 'neutral' {
  if (flag === 'critical') return 'danger';
  if (flag === 'low' || flag === 'high' || flag === 'abnormal') return 'warning';
  return 'neutral';
}

export const LAB_ERRORS = [
  'notAllowed',
  'notNow',
  'reasonRequired',
  'fourEyes',
  'testUnavailable',
  'invalid',
  'identityNotConfirmed',
  'encounterClosed',
  'nothingChanged',
  'alreadyCorrected',
  'specimenFixed',
  'tryAgain',
] as const;
export type LabError = (typeof LAB_ERRORS)[number];

export function labErrorKey(error: { code?: string; message?: string }): LabError {
  switch (error.message) {
    case 'NOT_NOW':
      return 'notNow';
    case 'REASON_REQUIRED':
      return 'reasonRequired';
    case 'FOUR_EYES':
      return 'fourEyes';
    case 'TEST_UNAVAILABLE':
      return 'testUnavailable';
    case 'INVALID':
    case 'ID_EXISTS':
      return 'invalid';
    case 'IDENTITY_NOT_CONFIRMED':
      return 'identityNotConfirmed';
    case 'ENCOUNTER_CLOSED':
      return 'encounterClosed';
    case 'NOTHING_CHANGED':
      return 'nothingChanged';
    case 'SPECIMEN_FIXED':
      return 'specimenFixed';
    case 'NOT_ALLOWED':
    case 'ROLE_NOT_BOOKABLE':
      return 'notAllowed';
    default:
      return error.code === '42501' ? 'notAllowed' : 'tryAgain';
  }
}

/** Result rows typed in the entry form, as the database expects them; incomplete rows are dropped. */
export function parseResultRows(
  rows: { code: string; label: string; value: string; unit: string; range: string; flag: string }[],
): {
  code: string;
  label: string;
  value: string;
  unit?: string;
  reference_range?: string;
  flag?: string;
}[] {
  return rows
    .map((r) => ({ ...r, code: r.code.trim(), label: r.label.trim(), value: r.value.trim() }))
    .filter((r) => r.code && r.label && r.value)
    .map((r) => ({
      code: r.code.toUpperCase(),
      label: r.label,
      value: r.value,
      ...(r.unit.trim() ? { unit: r.unit.trim() } : {}),
      ...(r.range.trim() ? { reference_range: r.range.trim() } : {}),
      ...((FLAGS as readonly string[]).includes(r.flag) ? { flag: r.flag } : {}),
    }));
}
