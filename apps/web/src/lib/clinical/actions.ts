'use server';

import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  type ClinicalError,
  clinicalErrorKey,
  CRITICALITIES,
  ENTRY_KINDS,
  IDENTITY_METHODS,
  VERIFICATION,
} from './rules';

/*
 * Every action runs with the clinician's own session. The database (migration 0029) checks the care relationship,
 * two-step sign-in, the identity check and the code lists; these actions only check the shape of what was typed.
 * Ids come from the browser, are created once and sent again unchanged on a retry (OFF-004).
 */

export interface ClinActionState {
  error?: ClinicalError;
  done?: boolean;
  /** Recorded allergies a medicine matches (ALLERGY_CONFLICT), shown with the error. */
  conflicts?: { code: string; display_fr: string; display_en: string; criticality: string }[];
}

const uuid = z.guid();
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const reason = z.string().trim().min(5).max(500);

function fields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
  return out;
}

function localeOf(form: FormData): Locale {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

function refresh(form: FormData, encounterId: string) {
  revalidatePath(`/${localeOf(form)}/clinician/consultations/${encounterId}`);
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<ClinActionState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  return error ? { error: clinicalErrorKey(error) } : { done: true };
}

export async function confirmIdentity(
  _: ClinActionState,
  form: FormData,
): Promise<ClinActionState> {
  const parsed = z
    .object({ encounterId: uuid, method: z.enum(IDENTITY_METHODS), confirmed: z.literal('on') })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const result = await rpc('confirm_patient_identity', {
    p_encounter_id: parsed.data.encounterId,
    p_method: parsed.data.method,
  });
  if (result.done) refresh(form, parsed.data.encounterId);
  return result;
}

const entrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('observation'),
    code: text(64).min(1),
    value_quantity: z.coerce.number().finite().optional(),
    value_result: optionalText(40),
    note: optionalText(500),
  }),
  z.object({
    kind: z.literal('condition'),
    code: text(64).min(1),
    verification_status: z.enum(VERIFICATION),
    onset_date: optionalText(10),
    note: optionalText(500),
  }),
  z.object({
    kind: z.literal('allergy'),
    code: text(64).min(1),
    criticality: z.enum(CRITICALITIES),
    verification_status: z.enum(VERIFICATION),
    reaction: optionalText(200),
    note: optionalText(500),
  }),
  z.object({
    kind: z.literal('medication'),
    code: text(64).min(1),
    dosage_text: optionalText(200),
    note: optionalText(500),
  }),
  z.object({
    kind: z.literal('immunization'),
    code: text(64).min(1),
    occurrence_date: optionalText(10),
    dose_number: z.coerce.number().int().min(1).max(20).optional(),
    note: optionalText(500),
  }),
]);

/** Records one chart entry; with amendsId + reason it corrects an earlier entry of the same kind (RULE-04). */
export async function recordEntry(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const raw = fields(form);
  // Empty optional inputs are absent, not zero.
  for (const k of ['value_quantity', 'dose_number']) if (raw[k] === '') delete raw[k];
  const ids = z
    .object({
      entryId: uuid,
      encounterId: uuid,
      kind: z.enum(ENTRY_KINDS),
      amendsId: uuid.optional().or(z.literal('').transform(() => undefined)),
      reason: z.string().optional(),
    })
    .safeParse(raw);
  const data = entrySchema.safeParse(raw);
  if (!ids.success || !data.success) return { error: 'invalid' };
  if (ids.data.amendsId && !reason.safeParse(ids.data.reason).success) {
    return { error: 'reasonRequired' };
  }
  const { kind: _kind, ...payload } = data.data;
  const result = await rpc('record_clinical_entry', {
    p_kind: ids.data.kind,
    p_id: ids.data.entryId,
    p_encounter_id: ids.data.encounterId,
    p_data: payload,
    p_amends_id: ids.data.amendsId ?? null,
    p_reason: ids.data.amendsId ? ids.data.reason?.trim() : null,
  });
  if (result.done) refresh(form, ids.data.encounterId);
  return result;
}

export async function markEnteredInError(
  _: ClinActionState,
  form: FormData,
): Promise<ClinActionState> {
  const parsed = z
    .object({
      encounterId: uuid,
      targetId: uuid,
      amendmentId: uuid,
      kind: z.enum([...ENTRY_KINDS, 'note']),
      reason,
    })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await rpc('mark_entered_in_error', {
    p_kind: parsed.data.kind,
    p_target_id: parsed.data.targetId,
    p_amendment_id: parsed.data.amendmentId,
    p_encounter_id: parsed.data.encounterId,
    p_reason: parsed.data.reason,
  });
  if (result.done) refresh(form, parsed.data.encounterId);
  return result;
}

const noteBody = z.string().trim().min(1).max(20000);

export async function saveNoteDraft(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const parsed = z
    .object({ noteId: uuid, encounterId: uuid, body: noteBody, sign: z.string().optional() })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const saved = await rpc('save_note_draft', {
    p_note_id: parsed.data.noteId,
    p_encounter_id: parsed.data.encounterId,
    p_body: parsed.data.body,
  });
  if (saved.done && parsed.data.sign === 'yes') {
    const signed = await rpc('sign_note', { p_note_id: parsed.data.noteId });
    refresh(form, parsed.data.encounterId);
    return signed;
  }
  if (saved.done) refresh(form, parsed.data.encounterId);
  return saved;
}

export async function amendNote(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const parsed = z
    .object({ newNoteId: uuid, targetId: uuid, encounterId: uuid, body: noteBody, reason })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'reasonRequired' };
  const result = await rpc('amend_note', {
    p_new_note_id: parsed.data.newNoteId,
    p_target_note_id: parsed.data.targetId,
    p_encounter_id: parsed.data.encounterId,
    p_body: parsed.data.body,
    p_reason: parsed.data.reason,
  });
  if (result.done) refresh(form, parsed.data.encounterId);
  return result;
}

export async function finishEncounter(
  _: ClinActionState,
  form: FormData,
): Promise<ClinActionState> {
  const parsed = z.object({ encounterId: uuid }).safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const result = await rpc('finish_encounter', { p_encounter_id: parsed.data.encounterId });
  if (result.done) refresh(form, parsed.data.encounterId);
  return result;
}
