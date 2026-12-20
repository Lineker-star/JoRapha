import { normalizeCameroonPhone, normalizeJoraphaId } from '@jorapha/domain';

/*
 * Registration and record management in the app (Step 2.2), with the same database functions as the web
 * (migration 0023). Online only: nothing is queued on the phone, and the database decides what is allowed.
 */

/** Message keys under "registration.errors". Unknown errors never show their text. */
export type RecordError =
  | 'registrationClosed'
  | 'noticeOutdated'
  | 'noticeRequired'
  | 'phoneInvalid'
  | 'nameRequired'
  | 'birthDateInvalid'
  | 'birthDateRequired'
  | 'birthDateUncertain'
  | 'relationshipInvalid'
  | 'registerFirst'
  | 'requestInvalid'
  | 'rateLimited'
  | 'durationInvalid'
  | 'alreadyDecided'
  | 'reasonRequired'
  | 'tooManyContacts'
  | 'ageRulesMissing'
  | 'hasAccount'
  | 'notActive'
  | 'notAllowed'
  | 'tryAgain';

const CODES: Record<string, RecordError> = {
  REGISTRATION_CLOSED: 'registrationClosed',
  NOTICE_OUTDATED: 'noticeOutdated',
  PHONE_INVALID: 'phoneInvalid',
  NAME_REQUIRED: 'nameRequired',
  BIRTH_DATE_INVALID: 'birthDateInvalid',
  BIRTH_DATE_REQUIRED: 'birthDateRequired',
  BIRTH_DATE_UNCERTAIN: 'birthDateUncertain',
  SEX_INVALID: 'birthDateInvalid',
  RELATIONSHIP_INVALID: 'relationshipInvalid',
  REGISTER_FIRST: 'registerFirst',
  REQUEST_INVALID: 'requestInvalid',
  RATE_LIMITED: 'rateLimited',
  DURATION_INVALID: 'durationInvalid',
  ALREADY_DECIDED: 'alreadyDecided',
  REASON_REQUIRED: 'reasonRequired',
  TOO_MANY_CONTACTS: 'tooManyContacts',
  // Approving a caregiver needs a known adult age; ending access needs a verified link (0023).
  AGE_RULES_MISSING: 'ageRulesMissing',
  HAS_ACCOUNT: 'hasAccount',
  NOT_ACTIVE: 'notActive',
};

export function recordErrorKey(error: { code?: string; message?: string }): RecordError {
  const known = error.message ? CODES[error.message] : undefined;
  if (known) return known;
  if (error.code === '42501') return 'notAllowed';
  if (error.code === 'PT429') return 'rateLimited';
  return 'tryAgain';
}

/**
 * True when the request probably never got an answer from the server. supabase-js returns a network failure as an
 * error with an empty code (and fetch can also throw), while every database or API refusal carries a code.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return true;
  const code = (error as { code?: unknown }).code;
  return typeof code !== 'string' || code === '';
}

/** "YYYY-MM-DD" typed on a phone keyboard, or nothing; null when it is not a real past date. */
export function parseBirthDate(input: string, today = new Date()): string | null | undefined {
  const value = input.trim();
  if (value === '') return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || !new Date(time).toISOString().startsWith(value)) return null;
  if (time > today.getTime() || value <= '1900-01-01') return null;
  return value;
}

/** A Cameroon phone in E.164, nothing when empty, or null when it is not a Cameroon number. */
export function parsePhone(input: string): string | null | undefined {
  if (input.trim() === '') return undefined;
  return normalizeCameroonPhone(input);
}

export function parseJoraphaId(input: string): string | null {
  return normalizeJoraphaId(input);
}

/** A birth date shown only as precisely as it is known (never a false exact day). */
export function birthKey(
  date: string | null,
  precision: string | null,
): { key: string; values: Record<string, string> } {
  if (!date) return { key: 'registration.profile.bornUnknown', values: {} };
  const year = date.slice(0, 4);
  switch (precision) {
    case 'exact':
      return { key: 'mobile.record.bornExact', values: { date: date.slice(0, 10) } };
    case 'year_month':
      return { key: 'mobile.record.bornMonth', values: { month: date.slice(0, 7) } };
    case 'year':
      return { key: 'mobile.record.bornYear', values: { year } };
    case 'estimated':
      return { key: 'mobile.record.bornAbout', values: { year } };
    default:
      return { key: 'registration.profile.bornUnknown', values: {} };
  }
}
