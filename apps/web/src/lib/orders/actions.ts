'use server';

import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ClinActionState } from '@/lib/clinical/actions';
import { clinicalErrorKey } from '@/lib/clinical/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { allergyConflictSchema, REFERRAL_STEPS, ROUTES, URGENCIES } from './rules';

/*
 * Prescriptions and referrals (Step 3.4). Every action runs with the signed-in person's own session; the database
 * (migration 0030) checks the role, the care relationship, two-step sign-in, consent and the allergy check. Ids come
 * from the browser, are created once and sent again unchanged on a retry (OFF-004).
 */

const uuid = z.guid();
const reason = z.string().trim().min(5).max(500);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

function fields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
  return out;
}

function localeOf(form: FormData): Locale {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

function refresh(form: FormData, encounterId?: string) {
  const locale = localeOf(form);
  if (encounterId) revalidatePath(`/${locale}/clinician/consultations/${encounterId}`);
  revalidatePath(`/${locale}/clinician/referrals`);
  revalidatePath(`/${locale}/facility/referrals`);
  revalidatePath(`/${locale}/patient/health`);
}

const prescribeSchema = z.object({
  prescriptionId: uuid,
  encounterId: uuid,
  code: z.string().trim().min(1).max(64),
  dose: z.string().trim().min(1).max(100),
  route: z.enum(ROUTES),
  frequency: z.string().trim().min(1).max(100),
  duration_days: z.coerce.number().int().min(1).max(365),
  quantity: z.coerce.number().positive().max(10000),
  quantity_unit: z.string().trim().min(1).max(30),
  instructions: optional(500),
  override: optional(500),
  // Allergy codes the clinician was shown (comma-separated): an override counts only for these.
  acknowledged: optional(1000),
});

/** A prescription from the essential-medicines list. A recorded allergy stops it unless a reason is given. */
export async function prescribe(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const parsed = prescribeSchema.safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('prescribe', {
    p_id: d.prescriptionId,
    p_encounter_id: d.encounterId,
    p_data: {
      code: d.code,
      dose: d.dose,
      route: d.route,
      frequency: d.frequency,
      duration_days: d.duration_days,
      quantity: d.quantity,
      quantity_unit: d.quantity_unit,
      instructions: d.instructions ?? null,
    },
    p_allergy_override_reason: d.acknowledged ? (d.override ?? null) : null,
    p_acknowledged_allergens: d.acknowledged
      ? d.acknowledged.split(',').filter((c) => /^[a-z0-9-]{1,64}$/.test(c))
      : null,
  });
  if (error) {
    const key = clinicalErrorKey(error);
    if (key !== 'allergyConflict') return { error: key };
    // Show which recorded allergies the medicine matches, so the clinician decides with the facts in front of them.
    const check = await supabase.schema('api').rpc('prescription_allergy_check', {
      p_encounter_id: d.encounterId,
      p_code: d.code,
    });
    const conflicts = allergyConflictSchema.safeParse(check.data);
    // Still blocked; without the list, "listed below" would point at nothing.
    if (check.error || !conflicts.success || conflicts.data.length === 0)
      return { error: 'allergyConflictUnlisted' };
    return {
      error: key,
      conflicts: conflicts.success
        ? conflicts.data.map((c) => ({
            code: c.allergen_code,
            display_fr: c.display_fr,
            display_en: c.display_en,
            criticality: c.criticality,
          }))
        : [],
    };
  }
  refresh(form, d.encounterId);
  return { done: true };
}

export async function cancelPrescription(
  _: ClinActionState,
  form: FormData,
): Promise<ClinActionState> {
  const parsed = z
    .object({ prescriptionId: uuid, encounterId: uuid.optional(), reason })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('cancel_prescription', {
    p_id: parsed.data.prescriptionId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: clinicalErrorKey(error) };
  refresh(form, parsed.data.encounterId);
  return { done: true };
}

const referralSchema = z.object({
  referralId: uuid,
  encounterId: uuid,
  to: uuid,
  urgency: z.enum(URGENCIES),
  reason: z.string().trim().min(5).max(500),
  summary: z.string().trim().min(5).max(2000),
  instructions: optional(500),
  draft: z.literal('yes').optional(),
});

/** A referral from the open consultation, sent at once (needs the patient's consent) or kept as a draft. */
export async function createReferral(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const parsed = referralSchema.safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('create_referral', {
    p_id: d.referralId,
    p_encounter_id: d.encounterId,
    p_to_organization_id: d.to,
    p_urgency: d.urgency,
    p_reason: d.reason,
    p_clinical_summary: d.summary,
    p_patient_instructions: d.instructions ?? null,
    p_send: d.draft !== 'yes',
  });
  if (error) return { error: clinicalErrorKey(error) };
  refresh(form, d.encounterId);
  return { done: true };
}

/** One step of a referral. Repeating a step already taken is a receipt, so a retry is safe. */
export async function referralStep(_: ClinActionState, form: FormData): Promise<ClinActionState> {
  const parsed = z
    .object({
      referralId: uuid,
      step: z.enum(REFERRAL_STEPS),
      note: optional(2000),
      encounterId: uuid.optional(),
    })
    .safeParse(fields(form));
  if (!parsed.success) return { error: 'invalid' };
  const { referralId, step, note, encounterId } = parsed.data;
  if ((step === 'cancel' || step === 'decline' || step === 'outcome') && (note ?? '').length < 5) {
    return { error: 'reasonRequired' };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('referral_step', {
    p_id: referralId,
    p_step: step,
    p_note: note ?? null,
    p_appointment_id: null,
  });
  if (error) return { error: clinicalErrorKey(error) };
  refresh(form, encounterId);
  return { done: true };
}
