import { z } from 'zod';

/** Message keys under "registration.errors" (both locales). */
export const REGISTRATION_ERRORS = [
  'registrationClosed',
  'noticeOutdated',
  'noticeRequired',
  'phoneInvalid',
  'nameRequired',
  'birthDateInvalid',
  'birthDateRequired',
  'relationshipInvalid',
  'registerFirst',
  'requestInvalid',
  'rateLimited',
  'durationInvalid',
  'alreadyDecided',
  'reasonRequired',
  'methodRequired',
  'ageRulesMissing',
  'notAChild',
  'reviewerInvolved',
  'secondReviewerRequired',
  'mergeClinicalData',
  'mergeAccounts',
  'mergeNotActive',
  'correctionPending',
  'nothingToChange',
  'tooManyContacts',
  'birthDateUncertain',
  'birthPrecisionRequired',
  'hasAccount',
  'notActive',
  'notAllowed',
  'tryAgain',
] as const;
export type RegistrationError = (typeof REGISTRATION_ERRORS)[number];

const CODES: Record<string, RegistrationError> = {
  REGISTRATION_CLOSED: 'registrationClosed',
  NOTICE_OUTDATED: 'noticeOutdated',
  PHONE_INVALID: 'phoneInvalid',
  NAME_REQUIRED: 'nameRequired',
  BIRTH_DATE_INVALID: 'birthDateInvalid',
  BIRTH_DATE_REQUIRED: 'birthDateRequired',
  SEX_INVALID: 'birthDateInvalid',
  RELATIONSHIP_INVALID: 'relationshipInvalid',
  REGISTER_FIRST: 'registerFirst',
  REQUEST_INVALID: 'requestInvalid',
  RATE_LIMITED: 'rateLimited',
  DURATION_INVALID: 'durationInvalid',
  ALREADY_DECIDED: 'alreadyDecided',
  REASON_REQUIRED: 'reasonRequired',
  METHOD_REQUIRED: 'methodRequired',
  AGE_RULES_MISSING: 'ageRulesMissing',
  NOT_A_CHILD: 'notAChild',
  REVIEWER_INVOLVED: 'reviewerInvolved',
  SECOND_REVIEWER_REQUIRED: 'secondReviewerRequired',
  MERGE_CLINICAL_DATA: 'mergeClinicalData',
  MERGE_ACCOUNTS: 'mergeAccounts',
  MERGE_NOT_ACTIVE: 'mergeNotActive',
  CORRECTION_PENDING: 'correctionPending',
  NOTHING_TO_CHANGE: 'nothingToChange',
  TOO_MANY_CONTACTS: 'tooManyContacts',
  BIRTH_DATE_UNCERTAIN: 'birthDateUncertain',
  HAS_ACCOUNT: 'hasAccount',
  NOT_ACTIVE: 'notActive',
};

/** Turns a database refusal into a message key. Unknown errors never leak their text to the screen. */
export function registrationErrorKey(error: {
  code?: string;
  message?: string;
}): RegistrationError {
  const known = error.message ? CODES[error.message] : undefined;
  if (known) return known;
  if (error.code === '42501') return 'notAllowed';
  if (error.code === 'PT429') return 'rateLimited';
  return 'tryAgain';
}

export const BIRTH_PRECISIONS = ['exact', 'year_month', 'year', 'estimated', 'unknown'] as const;
export const SEXES = ['female', 'male', 'other', 'unknown'] as const;
export const CHILD_RELATIONSHIPS = ['parent', 'legal_guardian'] as const;
export const ADULT_RELATIONSHIPS = [
  'spouse',
  'child',
  'sibling',
  'parent',
  'legal_guardian',
  'other',
] as const;
/** What someone may ask an adult for. Consenting for an adult is never requested (RULE-05). */
export const ADULT_SCOPES = [
  'view_record',
  'view_results',
  'book_appointments',
  'manage_profile',
  'receive_notifications',
] as const;
export const APPROVAL_MONTHS = [1, 3, 6, 12] as const;
/** No evidence file can be stored yet (uploads are closed): reviewers only record that they saw the original. */
export const REVIEW_METHOD = 'document_seen_in_person';
/** A child's birth date must say when guardian access ends: exact, month or year, never estimated. */
export const CHILD_BIRTH_PRECISIONS = ['exact', 'year_month', 'year'] as const;
export const CARE_PURPOSE = 'platform_care';

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v ? v : null));

/** A date typed in an <input type="date">, or nothing. */
export const dateInput = z
  .string()
  .optional()
  .transform((v) => (v ? v : null))
  .pipe(z.union([z.iso.date(), z.null()]));

export const personSchema = z
  .object({
    familyName: text(100).min(1),
    givenNames: text(150).min(1),
    birthDate: dateInput,
    birthPrecision: z.enum(BIRTH_PRECISIONS),
    sex: z.enum(SEXES),
    village: optional(150),
  })
  .refine((p) => (p.birthDate === null) === (p.birthPrecision === 'unknown'), {
    path: ['birthPrecision'],
  });

export const contactSchema = z.object({
  phone: optional(30),
  language: z.enum(['fr', 'en']),
  village: optional(150),
  district: optional(100),
  region: optional(100),
});

export const reasonSchema = text(500).min(3);
