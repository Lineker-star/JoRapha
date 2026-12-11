import 'server-only';

import { z } from 'zod';

import type { Loaded } from '@/lib/clinical/load';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  isVerificationCode,
  patientReferralListSchema,
  type PatientReferral,
  type Prescription,
  prescriptionListSchema,
  printSchema,
  type PrintablePrescription,
  type ReferralReport,
  reportSchema,
  type StaffReferral,
  staffReferralListSchema,
  verifySchema,
  type VerifyResult,
} from './rules';

/*
 * Reads for Step 3.4. Every list of a patient's prescriptions or referrals is one audited database call; a refusal
 * comes back as "not allowed" (and is logged by the database), a failed read throws.
 */

function refused(data: unknown): boolean {
  return !data || (typeof data === 'object' && !Array.isArray(data) && 'error' in data);
}

export async function loadPatientPrescriptions(patientId: string): Promise<Loaded<Prescription[]>> {
  if (!z.guid().safeParse(patientId).success) return { ok: false, reason: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('patient_prescriptions', { p_patient_id: patientId });
  if (error) throw new Error('could not read the prescriptions');
  if (refused(data)) return { ok: false, reason: 'notAllowed' };
  return { ok: true, value: prescriptionListSchema.parse(data) };
}

export async function loadPatientReferrals(patientId: string): Promise<Loaded<PatientReferral[]>> {
  if (!z.guid().safeParse(patientId).success) return { ok: false, reason: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('patient_referrals', { p_patient_id: patientId });
  if (error) throw new Error('could not read the referrals');
  if (refused(data)) return { ok: false, reason: 'notAllowed' };
  return { ok: true, value: patientReferralListSchema.parse(data) };
}

/** Referrals I wrote (outgoing) or sent to a facility where I work (incoming). Needs two-step sign-in. */
export async function loadMyReferrals(
  direction: 'outgoing' | 'incoming',
): Promise<Loaded<StaffReferral[]>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_referrals', { p_direction: direction });
  if (error) {
    if (error.code === '42501') return { ok: false, reason: 'mfa' };
    throw new Error('could not read the referrals');
  }
  return { ok: true, value: staffReferralListSchema.parse(data) };
}

export interface Destination {
  organization_id: string;
  name: string;
  kind: string;
}

/** Verified facilities a clinician may refer to (names only). */
export async function loadDestinations(): Promise<Destination[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('referral_destinations', {});
  if (error) throw new Error('could not read the facilities');
  return z
    .array(z.object({ organization_id: z.string(), name: z.string(), kind: z.string() }))
    .parse(data);
}

/** One prescription to print (audited as a disclosure). */
export async function loadPrintable(id: string): Promise<Loaded<PrintablePrescription>> {
  if (!z.guid().safeParse(id).success) return { ok: false, reason: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('prescription_for_print', { p_id: id });
  if (error) {
    if (error.code === '42501') return { ok: false, reason: 'notAllowed' };
    throw new Error('could not read the prescription');
  }
  if (refused(data)) return { ok: false, reason: 'notAllowed' };
  return { ok: true, value: printSchema.parse(data) };
}

/** The public check behind the QR code: validity, prescriber and date only. */
export async function verifyPrescription(code: string): Promise<VerifyResult> {
  if (!isVerificationCode(code)) return { found: false };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('verify_prescription', { p_code: code });
  if (error) throw new Error('could not check the prescription');
  return verifySchema.parse(data);
}

export async function loadReferralReport(organizationId: string): Promise<ReferralReport> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('open_referrals_report', { p_organization_id: organizationId });
  if (error) throw new Error('could not read the report');
  return reportSchema.parse(data);
}
