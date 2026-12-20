'use server';

import { normalizeJoraphaId } from '@jorapha/domain';
import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { normalizeCameroonPhone } from '@/lib/phone';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  ADULT_RELATIONSHIPS,
  ADULT_SCOPES,
  APPROVAL_MONTHS,
  CARE_PURPOSE,
  CHILD_RELATIONSHIPS,
  contactSchema,
  dateInput,
  personSchema,
  reasonSchema,
  registrationErrorKey,
  type RegistrationError,
  REVIEW_METHOD,
  SEXES,
  BIRTH_PRECISIONS,
} from './rules';

/*
 * Every action runs with the caller's own session. Authorization is decided by the database (migration 0023):
 * these actions only check the shape of what was typed, and never trust ids or roles sent by the browser.
 */

export interface RegActionState {
  error?: RegistrationError;
  done?: boolean;
}

const uuid = z.guid();

function localeOf(form: FormData): Locale {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

function field(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === 'string' ? value : undefined;
}

/** A phone typed in any usual form, as E.164; null when empty; undefined when it is not a Cameroon number. */
function phoneOf(value: string | null): string | null | undefined {
  if (!value) return null;
  return normalizeCameroonPhone(value) ?? undefined;
}

async function call(fn: string, args: Record<string, unknown>): Promise<RegActionState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  return error ? { error: registrationErrorKey(error) } : { done: true };
}

function refresh(locale: Locale, ...paths: string[]) {
  // '/patient' also stands for the pages that show the same record.
  const all = paths.includes('/patient')
    ? [...paths, '/patient/profile', '/patient/family']
    : paths;
  for (const path of all) revalidatePath(`/${locale}${path}`);
}

/**
 * Names the field that failed: a birth-date problem is not reported as a missing name. A date typed with its
 * precision left at "unknown" is refused with its own message, never saved as exact: an estimated date recorded
 * as certain misleads age display and duplicate checks (clinical-safety review, 2026-12-20).
 */
function personError(error: z.ZodError, form: FormData): RegistrationError {
  const failed = error.issues[0]?.path[0];
  if (failed === 'familyName' || failed === 'givenNames') return 'nameRequired';
  if (failed === 'birthPrecision') {
    return field(form, 'birthDate') ? 'birthPrecisionRequired' : 'birthDateRequired';
  }
  return 'birthDateInvalid';
}

function personOf(form: FormData) {
  return personSchema.safeParse({
    familyName: field(form, 'familyName'),
    givenNames: field(form, 'givenNames'),
    birthDate: field(form, 'birthDate'),
    birthPrecision: field(form, 'birthPrecision') ?? 'unknown',
    sex: field(form, 'sex') ?? 'unknown',
    village: field(form, 'village'),
  });
}

export async function registerPatient(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const person = personOf(form);
  if (!person.success) return { error: personError(person.error, form) };
  const contact = contactSchema.safeParse({
    phone: field(form, 'phone'),
    language: field(form, 'language') ?? locale,
    village: field(form, 'village'),
    district: field(form, 'district'),
    region: field(form, 'region'),
  });
  if (!contact.success) return { error: 'tryAgain' };
  const phone = phoneOf(contact.data.phone);
  if (phone === undefined) return { error: 'phoneInvalid' };
  const version = field(form, 'noticeVersion');
  if (field(form, 'noticeAccepted') !== 'yes' || !version) return { error: 'noticeRequired' };
  const ids = z
    .object({ id: uuid, key: uuid })
    .safeParse({ id: field(form, 'patientId'), key: field(form, 'key') });
  if (!ids.success) return { error: 'tryAgain' };
  const result = await call('register_patient', {
    p_patient_id: ids.data.id,
    p_idempotency_key: ids.data.key,
    p_family_name: person.data.familyName,
    p_given_names: person.data.givenNames,
    p_birth_date: person.data.birthDate,
    p_birth_date_precision: person.data.birthPrecision,
    p_sex: person.data.sex,
    p_phone: phone,
    p_village: person.data.village,
    p_district: contact.data.district,
    p_region: contact.data.region,
    p_preferred_language: contact.data.language,
    p_privacy_notice_version: version,
  });
  refresh(locale, '/patient');
  return result;
}

export async function updateContact(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const patientId = uuid.safeParse(field(form, 'patientId'));
  const contact = contactSchema.safeParse({
    phone: field(form, 'phone'),
    language: field(form, 'language'),
    village: field(form, 'village'),
    district: field(form, 'district'),
    region: field(form, 'region'),
  });
  if (!patientId.success || !contact.success) return { error: 'tryAgain' };
  const phone = phoneOf(contact.data.phone);
  if (phone === undefined) return { error: 'phoneInvalid' };
  const result = await call('update_contact_details', {
    p_patient_id: patientId.data,
    p_phone: phone,
    p_preferred_language: contact.data.language,
    p_village: contact.data.village,
    p_district: contact.data.district,
    p_region: contact.data.region,
  });
  refresh(locale, '/patient');
  return result;
}

export async function requestCorrection(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      requestId: uuid,
      patientId: uuid,
      familyName: z.string().trim().max(100).optional(),
      givenNames: z.string().trim().max(150).optional(),
      birthDate: dateInput,
      birthPrecision: z.enum(BIRTH_PRECISIONS).optional(),
      sex: z.union([z.enum(SEXES), z.literal('')]).optional(),
      reason: reasonSchema,
    })
    .safeParse({
      requestId: field(form, 'requestId'),
      patientId: field(form, 'patientId'),
      familyName: field(form, 'familyName'),
      givenNames: field(form, 'givenNames'),
      birthDate: field(form, 'birthDate'),
      birthPrecision: field(form, 'birthPrecision') || undefined,
      sex: field(form, 'sex'),
      reason: field(form, 'reason'),
    });
  if (!parsed.success) {
    const failed = parsed.error.issues[0]?.path[0];
    return {
      error:
        failed === 'birthDate' || failed === 'birthPrecision'
          ? 'birthDateInvalid'
          : 'reasonRequired',
    };
  }
  const p = parsed.data;
  const result = await call('request_identity_correction', {
    p_request_id: p.requestId,
    p_patient_id: p.patientId,
    p_family_name: p.familyName || null,
    p_given_names: p.givenNames || null,
    p_birth_date: p.birthDate,
    p_birth_date_precision: p.birthDate ? (p.birthPrecision ?? 'exact') : null,
    p_sex: p.sex || null,
    p_reason: p.reason,
  });
  refresh(locale, '/patient');
  return result;
}

export async function giveCareConsent(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      consentId: uuid,
      patientId: uuid,
      version: z.string().min(1).max(50),
      grantorLinkId: uuid.optional(),
    })
    .safeParse({
      consentId: field(form, 'consentId'),
      patientId: field(form, 'patientId'),
      version: field(form, 'noticeVersion'),
      grantorLinkId: field(form, 'grantorLinkId') || undefined,
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const result = await call('record_consent', {
    p_consent_id: parsed.data.consentId,
    p_patient_id: parsed.data.patientId,
    p_purpose: CARE_PURPOSE,
    p_policy_text_version: parsed.data.version,
    p_locale: locale,
    p_grantor_related_person_id: parsed.data.grantorLinkId ?? null,
  });
  refresh(locale, '/patient', `/patient/records/${parsed.data.patientId}`);
  return result;
}

export async function withdrawCareConsent(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      consentId: uuid,
      withdrawalId: uuid,
      reason: reasonSchema,
      grantorLinkId: uuid.optional(),
      patientId: uuid.optional(),
    })
    .safeParse({
      consentId: field(form, 'consentId'),
      withdrawalId: field(form, 'withdrawalId'),
      reason: field(form, 'reason'),
      grantorLinkId: field(form, 'grantorLinkId') || undefined,
      patientId: field(form, 'patientId') || undefined,
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('withdraw_consent', {
    p_consent_id: parsed.data.consentId,
    p_withdrawal_id: parsed.data.withdrawalId,
    p_reason: parsed.data.reason,
    p_grantor_related_person_id: parsed.data.grantorLinkId ?? null,
  });
  if (parsed.data.patientId) refresh(locale, `/patient/records/${parsed.data.patientId}`);
  refresh(locale, '/patient');
  return result;
}

export async function addEmergencyContact(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      contactId: uuid,
      patientId: uuid,
      name: z.string().trim().min(1).max(150),
      relationship: z.string().trim().max(50).optional(),
    })
    .safeParse({
      contactId: field(form, 'contactId'),
      patientId: field(form, 'patientId'),
      name: field(form, 'name'),
      relationship: field(form, 'relationship'),
    });
  if (!parsed.success) return { error: 'nameRequired' };
  const phone = phoneOf(field(form, 'phone') ?? null);
  if (!phone) return { error: 'phoneInvalid' };
  const result = await call('add_emergency_contact', {
    p_contact_id: parsed.data.contactId,
    p_patient_id: parsed.data.patientId,
    p_name: parsed.data.name,
    p_phone: phone,
    p_relationship: parsed.data.relationship ?? null,
  });
  refresh(locale, '/patient');
  return result;
}

export async function endEmergencyContact(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const contactId = uuid.safeParse(field(form, 'contactId'));
  if (!contactId.success) return { error: 'tryAgain' };
  const result = await call('end_emergency_contact', { p_contact_id: contactId.data });
  refresh(locale, '/patient');
  return result;
}

export async function registerDependant(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const person = personOf(form);
  if (!person.success) return { error: personError(person.error, form) };
  if (!person.data.birthDate) return { error: 'birthDateRequired' };
  const parsed = z
    .object({
      patientId: uuid,
      key: uuid,
      linkId: uuid,
      relationship: z.enum(CHILD_RELATIONSHIPS),
      version: z.string().min(1).max(50),
    })
    .safeParse({
      patientId: field(form, 'patientId'),
      key: field(form, 'key'),
      linkId: field(form, 'linkId'),
      relationship: field(form, 'relationship'),
      version: field(form, 'noticeVersion'),
    });
  if (!parsed.success) return { error: 'relationshipInvalid' };
  const result = await call('register_dependant', {
    p_patient_id: parsed.data.patientId,
    p_idempotency_key: parsed.data.key,
    p_link_id: parsed.data.linkId,
    p_relationship: parsed.data.relationship,
    p_family_name: person.data.familyName,
    p_given_names: person.data.givenNames,
    p_birth_date: person.data.birthDate,
    p_birth_date_precision: person.data.birthPrecision,
    p_sex: person.data.sex,
    p_village: person.data.village,
    p_privacy_notice_version: parsed.data.version,
  });
  refresh(locale, '/patient');
  return result;
}

export async function requestAdultAccess(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const joraphaId = normalizeJoraphaId(field(form, 'joraphaId') ?? '');
  const parsed = z
    .object({
      requestId: uuid,
      familyName: z.string().trim().min(1).max(100),
      relationship: z.enum(ADULT_RELATIONSHIPS),
      scopes: z.array(z.enum(ADULT_SCOPES)).min(1),
    })
    .safeParse({
      requestId: field(form, 'requestId'),
      familyName: field(form, 'familyName'),
      relationship: field(form, 'relationship'),
      scopes: form.getAll('scopes'),
    });
  if (!parsed.success || !joraphaId) return { error: 'requestInvalid' };
  const result = await call('request_caregiver_access', {
    p_request_id: parsed.data.requestId,
    p_jorapha_id: joraphaId,
    p_family_name: parsed.data.familyName,
    p_relationship: parsed.data.relationship,
    p_scopes: parsed.data.scopes,
  });
  refresh(locale, '/patient');
  return result;
}

export async function answerAccessRequest(
  _: RegActionState,
  form: FormData,
): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      requestId: uuid,
      approve: z.enum(['yes', 'no']),
      months: z.coerce.number().pipe(z.union(APPROVAL_MONTHS.map((m) => z.literal(m)))),
    })
    .safeParse({
      requestId: field(form, 'requestId'),
      approve: field(form, 'approve'),
      months: field(form, 'months') ?? '12',
    });
  if (!parsed.success) return { error: 'durationInvalid' };
  const result = await call('answer_caregiver_request', {
    p_request_id: parsed.data.requestId,
    p_approve: parsed.data.approve === 'yes',
    p_months: parsed.data.months,
  });
  refresh(locale, '/patient');
  return result;
}

export async function endAccess(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const linkId = uuid.safeParse(field(form, 'linkId'));
  if (!linkId.success) return { error: 'tryAgain' };
  const result = await call('end_caregiver_access', {
    p_link_id: linkId.data,
    p_reason: field(form, 'reason') ?? '',
  });
  refresh(locale, '/patient');
  return result;
}

// ── Records reviewers ───────────────────────────────────────────────────────────────────────────

export async function decideLink(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      linkId: uuid,
      approve: z.enum(['yes', 'no']),
      seen: z.literal('yes').optional(),
      note: reasonSchema,
    })
    .safeParse({
      linkId: field(form, 'linkId'),
      approve: field(form, 'approve'),
      seen: field(form, 'seen'),
      note: field(form, 'note'),
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('decide_caregiver_link', {
    p_link_id: parsed.data.linkId,
    p_approve: parsed.data.approve === 'yes',
    p_method: parsed.data.seen ? REVIEW_METHOD : null,
    p_note: parsed.data.note,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function decideLegal(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      requestId: uuid,
      approve: z.enum(['yes', 'no']),
      seen: z.literal('yes').optional(),
      note: reasonSchema,
      validUntil: dateInput,
    })
    .safeParse({
      requestId: field(form, 'requestId'),
      approve: field(form, 'approve'),
      seen: field(form, 'seen'),
      note: field(form, 'note'),
      validUntil: field(form, 'validUntil'),
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('decide_access_request', {
    p_request_id: parsed.data.requestId,
    p_approve: parsed.data.approve === 'yes',
    p_method: parsed.data.seen ? REVIEW_METHOD : null,
    p_note: parsed.data.note,
    p_valid_until: parsed.data.validUntil,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function revokeLink(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({ linkId: uuid, reason: reasonSchema })
    .safeParse({ linkId: field(form, 'linkId'), reason: field(form, 'reason') });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('revoke_caregiver_link', {
    p_link_id: parsed.data.linkId,
    p_reason: parsed.data.reason,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function decideCorrection(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({ requestId: uuid, apply: z.enum(['yes', 'no']), note: reasonSchema })
    .safeParse({
      requestId: field(form, 'requestId'),
      apply: field(form, 'apply'),
      note: field(form, 'note'),
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('decide_identity_correction', {
    p_request_id: parsed.data.requestId,
    p_apply: parsed.data.apply === 'yes',
    p_note: parsed.data.note,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function closeDuplicate(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({ candidateId: uuid, note: reasonSchema })
    .safeParse({ candidateId: field(form, 'candidateId'), note: field(form, 'note') });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('close_duplicate_candidate', {
    p_candidate_id: parsed.data.candidateId,
    p_note: parsed.data.note,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function proposeMerge(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({
      requestId: uuid,
      a: uuid,
      b: uuid,
      keep: z.enum(['a', 'b']),
      reason: z.string().trim().min(10).max(500),
    })
    .safeParse({
      requestId: field(form, 'requestId'),
      a: field(form, 'a'),
      b: field(form, 'b'),
      keep: field(form, 'keep'),
      reason: field(form, 'reason'),
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const p = parsed.data;
  const [target, source] = p.keep === 'a' ? [p.a, p.b] : [p.b, p.a];
  const result = await call('propose_merge', {
    p_request_id: p.requestId,
    p_source_patient_id: source,
    p_target_patient_id: target,
    p_reason: p.reason,
  });
  refresh(locale, '/admin/records');
  return result;
}

export async function decideMerge(_: RegActionState, form: FormData): Promise<RegActionState> {
  const locale = localeOf(form);
  const parsed = z
    .object({ requestId: uuid, approve: z.enum(['yes', 'no']), note: reasonSchema })
    .safeParse({
      requestId: field(form, 'requestId'),
      approve: field(form, 'approve'),
      note: field(form, 'note'),
    });
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await call('decide_merge', {
    p_request_id: parsed.data.requestId,
    p_approve: parsed.data.approve === 'yes',
    p_note: parsed.data.note,
  });
  refresh(locale, '/admin/records');
  return result;
}
