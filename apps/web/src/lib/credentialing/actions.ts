'use server';

import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { normalizeCameroonPhone } from '@/lib/phone';
import { supabaseEnv } from '@/lib/supabase/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  credentialsPayload,
  type CredentialingError,
  decisionSchema,
  DOCUMENT_EXTENSIONS,
  DOCUMENTS_BUCKET,
  DOCUMENTS_FUNCTION,
  errorKey,
  evidencePathSchema,
  idsOf,
  fileVersionSchema,
  parseApplication,
  parseProfessionRole,
  parseRenewal,
  professionSchema,
  SEALED_PATH_PREFIX,
  STAFF_ROLES,
  uploadRequestSchema,
} from './rules';

/*
 * Every action runs with the caller's own session (publishable key + JWT). Authorization is decided by the
 * database: the api.* functions and the Storage policies of migration 0018.
 */

export interface ActionState {
  error?: CredentialingError;
  done?: boolean;
}

const id = z.guid();

function localeOf(form: FormData): Locale {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

/** Calls the Edge Function with the caller's own session and turns its refusal codes into message keys. */
async function callDocuments(
  body: { action: 'seal'; path: string } | { action: 'open'; credentialId: string },
): Promise<{ data: unknown } | { error: CredentialingError }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.functions.invoke(DOCUMENTS_FUNCTION, { body });
  if (!error) return { data };
  const response: unknown = (error as { context?: unknown }).context;
  if (!(response instanceof Response)) return { error: 'tryAgain' };
  const answer: unknown = await response.json().catch(() => null);
  const code = z.object({ error: z.string() }).safeParse(answer);
  return { error: code.success ? errorKey({ message: code.data.error }) : 'tryAgain' };
}

/** After an upload: the document counts only once it is checked and copied to the locked bucket. */
export async function sealDocument(path: string): Promise<ActionState> {
  const parsed = evidencePathSchema.safeParse(path);
  if (!parsed.success) return { error: 'invalidDocument' };
  const result = await callDocuments({ action: 'seal', path: parsed.data });
  return 'error' in result ? { error: result.error } : { done: true };
}

export type UploadTicket = { path: string; url: string } | { error: CredentialingError };

/**
 * Upload URL for one document. The database first reserves the name: it refuses while uploads are closed (no
 * malware scanner), without MFA, and above the per-account limit, so no link is ever issued for those.
 */
export async function requestDocumentUpload(input: {
  type: string;
  size: number;
}): Promise<UploadTicket> {
  const parsed = uploadRequestSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalidDocument' };
  const supabase = await createSupabaseServerClient();
  const reserved = await supabase
    .schema('api')
    .rpc('reserve_evidence_upload', { p_extension: DOCUMENT_EXTENSIONS[parsed.data.type] });
  if (reserved.error) return { error: errorKey(reserved.error) };
  const path = evidencePathSchema.safeParse(reserved.data);
  if (!path.success) return { error: 'uploadFailed' };
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUploadUrl(path.data);
  if (error || !data) return { error: 'uploadFailed' };
  return { path: data.path, url: data.signedUrl };
}

export async function submitApplication(_prev: ActionState, form: FormData): Promise<ActionState> {
  const app = parseApplication(form);
  if (!app) return { error: 'invalidApplication' };
  const phone = app.phone.trim() ? normalizeCameroonPhone(app.phone) : null;
  if (app.phone.trim() && !phone) return { error: 'invalidPhone' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('submit_practitioner_application', {
    p_family_name: app.familyName,
    p_given_names: app.givenNames,
    p_display_name: app.displayName,
    p_phone: phone,
    p_specialty_code: app.specialty,
    p_organization_id: app.organizationId,
    p_credentials: credentialsPayload(app),
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/apply`);
  return { done: true };
}

/** The applicant answers a request for more information with a new document. */
export async function respondToInfoRequest(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({
      credentialId: id,
      path: evidencePathSchema,
      note: z.string().trim().max(500),
    })
    .safeParse({
      credentialId: form.get('credentialId'),
      path: form.get('response.evidencePath'),
      note: form.get('note') ?? '',
    });
  if (!parsed.success) return { error: 'invalidDocument' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('respond_to_info_request', {
    p_credential_id: parsed.data.credentialId,
    p_evidence_path: parsed.data.path,
    p_note: parsed.data.note || null,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/apply`);
  return { done: true };
}

/** Only after a success: a refresh after a refusal would put a new file behind the same filled-in form. */
function refreshQueue(form: FormData) {
  revalidatePath(`/${localeOf(form)}/admin/verification`, 'layout');
}

export async function startReview(_prev: ActionState, form: FormData): Promise<ActionState> {
  const practitionerId = id.safeParse(form.get('practitionerId'));
  if (!practitionerId.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .schema('api')
    .rpc('start_credential_review', { p_practitioner_id: practitionerId.data });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export async function decideReview(_prev: ActionState, form: FormData): Promise<ActionState> {
  const practitionerId = id.safeParse(form.get('practitionerId'));
  const decision = decisionSchema.safeParse({
    decision: form.get('decision'),
    source: form.get('source') ?? '',
    expiresOn: form.get('expiresOn') ?? '',
    notes: form.get('notes') ?? '',
  });
  const fileVersion = fileVersionSchema.safeParse(form.get('fileVersion'));
  if (!fileVersion.success) return { error: 'staleFile' };
  if (!practitionerId.success || !decision.success) return { error: 'invalidDecision' };
  const d = decision.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('decide_credential_review', {
    p_practitioner_id: practitionerId.data,
    p_decision: d.decision,
    p_file_version: fileVersion.data,
    p_official_source: d.decision === 'approve' ? d.source : null,
    p_expires_on: d.decision === 'approve' ? d.expiresOn : null,
    p_notes: d.notes || null,
    p_confirmed: idsOf(form, 'confirmed'),
    p_matches: idsOf(form, 'match'),
    p_match_reason: z.string().max(1000).catch('').parse(form.get('matchReason')) || null,
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

/** Renewal of a registration: the same evidence rules as an application; roles never change. */
export async function decideRenewal(_prev: ActionState, form: FormData): Promise<ActionState> {
  const credentialId = id.safeParse(form.get('credentialId'));
  const decision = decisionSchema.safeParse({
    decision: form.get('decision'),
    source: form.get('source') ?? '',
    expiresOn: form.get('expiresOn') ?? '',
    notes: form.get('notes') ?? '',
  });
  const fileVersion = fileVersionSchema.safeParse(form.get('fileVersion'));
  if (!fileVersion.success) return { error: 'staleFile' };
  if (!credentialId.success || !decision.success) return { error: 'invalidDecision' };
  const d = decision.data;
  if (d.decision === 'request_info') return { error: 'invalidDecision' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('decide_credential_renewal', {
    p_credential_id: credentialId.data,
    p_decision: d.decision,
    p_file_version: fileVersion.data,
    p_official_source: d.decision === 'approve' ? d.source : null,
    p_expires_on: d.decision === 'approve' ? d.expiresOn : null,
    p_notes: d.notes || null,
    p_confirmed: idsOf(form, 'confirmed'),
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export async function submitRenewal(_prev: ActionState, form: FormData): Promise<ActionState> {
  const renewal = parseRenewal(form);
  if (!renewal) return { error: 'invalidApplication' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('submit_credential_renewal', {
    p_issuer: renewal.issuer,
    p_number: renewal.number,
    p_evidence_path: renewal.evidencePath,
    p_issued_on: renewal.issuedOn,
    p_expires_on: renewal.expiresOn,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/apply`);
  return { done: true };
}

/** Same evidence rules as an approval: documents opened and confirmed, and an official source. */
export async function verifyProfession(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      practitionerId: id,
      fileVersion: fileVersionSchema,
      profession: professionSchema,
      source: z.string().trim().min(3).max(300),
    })
    .safeParse({
      practitionerId: form.get('practitionerId'),
      fileVersion: form.get('fileVersion'),
      profession: form.get('profession'),
      source: form.get('professionSource'),
    });
  if (!parsed.success) return { error: 'invalidDecision' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('verify_profession', {
    p_practitioner_id: parsed.data.practitionerId,
    p_file_version: parsed.data.fileVersion,
    p_profession_code: parsed.data.profession,
    p_official_source: parsed.data.source,
    p_confirmed: idsOf(form, 'confirmed'),
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export async function activatePractitioner(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const parsed = z.object({ practitionerId: id, fileVersion: fileVersionSchema }).safeParse({
    practitionerId: form.get('practitionerId'),
    fileVersion: form.get('fileVersion'),
  });
  const chosen = parseProfessionRole(form.get('professionRole'));
  if (!parsed.success || !chosen || form.get('confirm') !== 'yes') return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('activate_practitioner', {
    p_practitioner_id: parsed.data.practitionerId,
    p_file_version: parsed.data.fileVersion,
    p_role_code: chosen.role,
    p_profession_code: chosen.profession,
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export interface DocumentState {
  error?: CredentialingError;
  url?: string;
}

/** Reviewer: the Edge Function audits the access and returns a link to the sealed copy (5 minutes). */
export async function openDocument(_prev: DocumentState, form: FormData): Promise<DocumentState> {
  const credentialId = id.safeParse(form.get('credentialId'));
  if (!credentialId.success) return { error: 'tryAgain' };
  const result = await callDocuments({ action: 'open', credentialId: credentialId.data });
  if ('error' in result) return { error: result.error };
  const answer = z
    .object({ signedPath: z.string().startsWith(SEALED_PATH_PREFIX) })
    .safeParse(result.data);
  if (!answer.success) return { error: 'tryAgain' };
  return { url: new URL(answer.data.signedPath, supabaseEnv().url).toString() };
}

/** Invites an active practitioner: nothing is granted until they accept. */
export async function inviteStaff(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z
    .object({ practitionerId: id, organizationId: id, role: z.enum(STAFF_ROLES) })
    .safeParse({
      practitionerId: form.get('practitionerId'),
      organizationId: form.get('organizationId'),
      role: form.get('role'),
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('invite_staff', {
    p_practitioner_id: parsed.data.practitionerId,
    p_organization_id: parsed.data.organizationId,
    p_role_code: parsed.data.role,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/facility/staff`);
  return { done: true };
}

/** Answers a request addressed to me: a facility confirms an applicant, a practitioner accepts an invitation. */
export async function respondAffiliation(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      affiliationId: id,
      answer: z.enum(['accept', 'decline']),
      reason: z.string().trim().max(500),
    })
    .safeParse({
      affiliationId: form.get('affiliationId'),
      answer: form.get('answer'),
      reason: form.get('reason') ?? '',
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const { affiliationId, answer, reason } = parsed.data;
  if (answer === 'decline' && reason.length < 3) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('respond_affiliation', {
    p_affiliation_id: affiliationId,
    p_accept: answer === 'accept',
    p_reason: reason || null,
  });
  if (error) return { error: errorKey(error) };
  const locale = localeOf(form);
  revalidatePath(`/${locale}/facility/staff`);
  revalidatePath(`/${locale}/apply`);
  return { done: true };
}

/** A facility takes back an invitation, or its confirmation of someone who is not active yet. */
export async function withdrawAffiliation(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const affiliationId = id.safeParse(form.get('affiliationId'));
  const reason = z.string().trim().min(3).max(500).safeParse(form.get('reason'));
  if (!affiliationId.success) return { error: 'tryAgain' };
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('withdraw_affiliation', {
    p_affiliation_id: affiliationId.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/facility/staff`);
  return { done: true };
}

/** Stops a practitioner's clinical permissions at once. Reinstatement does not exist (governance decision). */
export async function suspendPractitioner(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const practitionerId = id.safeParse(form.get('practitionerId'));
  const reason = z.string().trim().min(3).max(500).safeParse(form.get('reason'));
  if (!practitionerId.success || form.get('confirm') !== 'yes') return { error: 'tryAgain' };
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('suspend_practitioner', {
    p_practitioner_id: practitionerId.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

/** Restarts someone's count of 60 upload names. Audited; nothing is deleted. */
export async function resetUploadLimit(_prev: ActionState, form: FormData): Promise<ActionState> {
  const practitionerId = id.safeParse(form.get('practitionerId'));
  const reason = z.string().trim().min(3).max(500).safeParse(form.get('reason'));
  if (!practitionerId.success) return { error: 'tryAgain' };
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('reset_evidence_uploads', {
    p_practitioner_id: practitionerId.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  return { done: true };
}

export async function endStaffRole(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z
    .object({ roleId: id, reason: z.string().trim().min(3).max(500) })
    .safeParse({ roleId: form.get('roleId'), reason: form.get('reason') });
  if (!parsed.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('end_staff_role', {
    p_practitioner_role_id: parsed.data.roleId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/facility/staff`);
  return { done: true };
}

export async function markNoticeRead(form: FormData): Promise<void> {
  const noticeId = id.safeParse(form.get('noticeId'));
  if (noticeId.success) {
    const supabase = await createSupabaseServerClient();
    await supabase
      .schema('api')
      .rpc('mark_notification_read', { p_notification_id: noticeId.data });
  }
  revalidatePath(`/${localeOf(form)}`, 'layout');
}

/** Marks the unread notices of the list shown as read, one by one: the database accepts only the person's own. */
export async function markAllNoticesRead(form: FormData): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const ids = z.array(id).max(100).safeParse(form.getAll('noticeId'));
  if (ids.success)
    await Promise.all(
      ids.data.map((n) =>
        supabase.schema('api').rpc('mark_notification_read', { p_notification_id: n }),
      ),
    );
  revalidatePath(`/${localeOf(form)}`, 'layout');
}
