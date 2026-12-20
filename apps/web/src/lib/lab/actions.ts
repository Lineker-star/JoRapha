'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type LabError, labErrorKey, parseResultRows } from './rules';

export interface LabState {
  error?: LabError;
  done?: boolean;
}

const id = z.guid();

async function rpc(fn: string, args: Record<string, unknown>): Promise<LabState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: labErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  return { done: true };
}

export async function orderTest(_prev: LabState, form: FormData): Promise<LabState> {
  const p = z
    .object({
      requestId: id,
      encounterId: id,
      catalogueId: id,
      priority: z.enum(['routine', 'urgent']),
      note: z.string().max(500).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('order_lab_test', {
    p_id: p.data.requestId,
    p_encounter_id: p.data.encounterId,
    p_catalogue_id: p.data.catalogueId,
    p_priority: p.data.priority,
    p_note: p.data.note ?? null,
  });
}

export async function labStep(_prev: LabState, form: FormData): Promise<LabState> {
  const p = z
    .object({
      requestId: id,
      step: z.enum(['collected', 'received', 'processing', 'rejected']),
      reason: z.string().max(300).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('lab_step', {
    p_request_id: p.data.requestId,
    p_step: p.data.step,
    p_reason: p.data.reason ?? null,
  });
}

const currentSchema = z.array(
  z.object({
    code: z.string(),
    label: z.string(),
    value: z.string(),
    unit: z.string().nullable(),
    reference_range: z.string().nullable(),
    flag: z.string().nullable(),
  }),
);

/** The rows typed, without those equal to a current row: an unchanged value is never marked "corrected". */
function resultRows(form: FormData) {
  // As many rows as the form shows (more than 6 when a request has more current results).
  const count = Array.from({ length: 50 }, (_, i) => i).findIndex((i) => !form.has(`code${i}`));
  const rows = Array.from({ length: count < 0 ? 50 : count }, (_, i) => ({
    code: String(form.get(`code${i}`) ?? ''),
    label: String(form.get(`label${i}`) ?? ''),
    value: String(form.get(`value${i}`) ?? ''),
    unit: String(form.get(`unit${i}`) ?? ''),
    range: String(form.get(`range${i}`) ?? ''),
    flag: String(form.get(`flag${i}`) ?? ''),
  }));
  let current: z.infer<typeof currentSchema> = [];
  try {
    current = currentSchema.parse(JSON.parse(String(form.get('current') ?? '[]')));
  } catch {
    current = [];
  }
  return parseResultRows(rows).filter(
    (row) =>
      !current.some(
        (c) =>
          c.code === row.code &&
          c.label === row.label &&
          c.value === row.value &&
          (c.unit ?? undefined) === row.unit &&
          (c.reference_range ?? undefined) === row.reference_range &&
          (c.flag ?? undefined) === row.flag,
      ),
  );
}

export async function enterResults(_prev: LabState, form: FormData): Promise<LabState> {
  const requestId = id.safeParse(form.get('requestId'));
  if (!requestId.success) return { error: 'invalid' };
  const results = resultRows(form);
  if (results.length === 0) return { error: form.get('current') ? 'nothingChanged' : 'invalid' };
  return rpc('enter_lab_results', { p_request_id: requestId.data, p_results: results });
}

/** Corrects a released result: it is withdrawn until a validator releases it again (0053). */
export async function correctResults(_prev: LabState, form: FormData): Promise<LabState> {
  const requestId = id.safeParse(form.get('requestId'));
  const reason = z.string().trim().min(5).max(300).safeParse(form.get('reason'));
  if (!requestId.success) return { error: 'invalid' };
  if (!reason.success) return { error: 'reasonRequired' };
  const results = resultRows(form);
  if (results.length === 0) return { error: form.get('current') ? 'nothingChanged' : 'invalid' };
  const result = await rpc('correct_lab_result', {
    p_request_id: requestId.data,
    p_results: results,
    p_reason: reason.data,
  });
  // Not released any more: usually because this correction already arrived and the answer was lost.
  return result.error === 'notNow' ? { error: 'alreadyCorrected' } : result;
}

export async function releaseResult(_prev: LabState, form: FormData): Promise<LabState> {
  const requestId = id.safeParse(form.get('requestId'));
  if (!requestId.success) return { error: 'invalid' };
  return rpc('release_lab_result', { p_request_id: requestId.data });
}

export async function reviewResult(_prev: LabState, form: FormData): Promise<LabState> {
  const p = z
    .object({ requestId: id, note: z.string().max(1000).optional() })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('review_lab_result', { p_request_id: p.data.requestId, p_note: p.data.note ?? null });
}

export async function upsertTest(_prev: LabState, form: FormData): Promise<LabState> {
  const p = z
    .object({
      labId: id,
      code: z.string().min(2).max(31),
      // Absent on retire/restore: the database keeps the current names and flag of an existing test.
      nameFr: z.string().min(2).max(150).optional(),
      nameEn: z.string().min(2).max(150).optional(),
      specimen: z.enum(['blood', 'urine', 'stool', 'sputum', 'swab', 'other']),
      sensitive: z.string().optional(),
      // Whole francs, digits only ("1e3", "0x10" or 12 digits are refused here, not by the database).
      price: z
        .string()
        .trim()
        .regex(/^\d{0,9}$/)
        .optional(),
      active: z.enum(['true', 'false']).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  // The add/edit form always names the test; only retire/restore (which sends `active`) leaves the names out.
  if (p.data.active === undefined && (!p.data.nameFr || !p.data.nameEn))
    return { error: 'invalid' };
  // Blank keeps the current price of an existing test (migration 0054).
  const price = p.data.price ? Number(p.data.price) : null;
  return rpc('upsert_lab_test', {
    p_organization_id: p.data.labId,
    p_code: p.data.code,
    p_name_fr: p.data.nameFr ?? null,
    p_name_en: p.data.nameEn ?? null,
    p_specimen_type: p.data.specimen,
    // Ticked marks the test sensitive; unticked never clears the flag of an existing test (0054).
    p_sensitive: p.data.sensitive === 'on' ? true : null,
    p_price_xaf: price,
    p_active: p.data.active !== 'false',
  });
}

export async function setValidator(_prev: LabState, form: FormData): Promise<LabState> {
  const p = z
    .object({ labId: id, userId: id, active: z.enum(['true', 'false']) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('set_lab_validator', {
    p_organization_id: p.data.labId,
    p_user_account_id: p.data.userId,
    p_active: p.data.active === 'true',
  });
}
