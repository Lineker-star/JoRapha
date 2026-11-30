'use server';

import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { getAuthState } from '@/lib/auth/session';
import { normalizeCameroonPhone } from '@/lib/phone';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  credentialsPayload,
  type CredentialingError,
  decisionSchema,
  DOCUMENT_URL_SECONDS,
  DOCUMENTS_BUCKET,
  errorKey,
  evidencePath,
  evidencePathSchema,
  fileVersionSchema,
  parseApplication,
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

export type UploadTicket = { path: string; url: string } | { error: CredentialingError };

/** One-time upload URL for one document in the caller's own folder; the browser sends the file to Storage. */
export async function requestDocumentUpload(input: {
  type: string;
  size: number;
}): Promise<UploadTicket> {
  const parsed = uploadRequestSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalidDocument' };
  const { userId, aal } = await getAuthState();
  if (!userId || aal !== 'aal2') return { error: 'mfaRequired' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUploadUrl(evidencePath(userId, parsed.data.type, crypto.randomUUID()));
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
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export async function activatePractitioner(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({ practitionerId: id, role: z.enum(STAFF_ROLES), fileVersion: fileVersionSchema })
    .safeParse({
      practitionerId: form.get('practitionerId'),
      role: form.get('role'),
      fileVersion: form.get('fileVersion'),
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('activate_practitioner', {
    p_practitioner_id: parsed.data.practitionerId,
    p_file_version: parsed.data.fileVersion,
    p_role_code: parsed.data.role,
  });
  if (error) return { error: errorKey(error) };
  refreshQueue(form);
  return { done: true };
}

export interface DocumentState {
  error?: CredentialingError;
  url?: string;
}

/** Reviewer: audits the access, then returns a link to the document that works for 5 minutes. */
export async function openDocument(_prev: DocumentState, form: FormData): Promise<DocumentState> {
  const credentialId = id.safeParse(form.get('credentialId'));
  if (!credentialId.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { data: path, error } = await supabase
    .schema('api')
    .rpc('open_credential_document', { p_credential_id: credentialId.data });
  if (error) return { error: errorKey(error) };
  // Checked again before it goes into a URL that carries the reviewer's token.
  if (!evidencePathSchema.safeParse(path).success) return { error: 'documentMissing' };
  const signed = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(path as string, DOCUMENT_URL_SECONDS, { download: true });
  return signed.data ? { url: signed.data.signedUrl } : { error: 'tryAgain' };
}

export async function addStaffRole(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z
    .object({ practitionerId: id, organizationId: id, role: z.enum(STAFF_ROLES) })
    .safeParse({
      practitionerId: form.get('practitionerId'),
      organizationId: form.get('organizationId'),
      role: form.get('role'),
    });
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('add_staff_role', {
    p_practitioner_id: parsed.data.practitionerId,
    p_organization_id: parsed.data.organizationId,
    p_role_code: parsed.data.role,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${localeOf(form)}/facility/staff`);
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
