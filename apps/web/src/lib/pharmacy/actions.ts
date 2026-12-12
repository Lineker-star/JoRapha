'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type PharmacyError, pharmacyErrorKey } from './rules';

export interface PharmacyState {
  error?: PharmacyError;
  done?: boolean;
}

const id = z.guid();

async function rpc(fn: string, args: Record<string, unknown>): Promise<PharmacyState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: pharmacyErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  return { done: true };
}

export async function sendPrescription(
  _prev: PharmacyState,
  form: FormData,
): Promise<PharmacyState> {
  const p = z
    .object({ routingId: id, prescriptionId: id, pharmacyId: id })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('send_prescription', {
    p_id: p.data.routingId,
    p_prescription_id: p.data.prescriptionId,
    p_pharmacy_id: p.data.pharmacyId,
  });
}

export async function withdrawPrescription(
  _prev: PharmacyState,
  form: FormData,
): Promise<PharmacyState> {
  const p = id.safeParse(form.get('routingId'));
  if (!p.success) return { error: 'invalid' };
  return rpc('withdraw_prescription', { p_routing_id: p.data });
}

export async function decide(_prev: PharmacyState, form: FormData): Promise<PharmacyState> {
  const p = z
    .object({
      routingId: id,
      decision: z.enum(['validated', 'queried', 'declined']),
      note: z.string().max(500).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('pharmacy_decide', {
    p_routing_id: p.data.routingId,
    p_decision: p.data.decision,
    p_note: p.data.note ?? null,
  });
}

export async function dispense(_prev: PharmacyState, form: FormData): Promise<PharmacyState> {
  const p = z
    .object({
      dispenseId: id,
      routingId: id,
      quantity: z.coerce.number().positive().max(10000),
      note: z.string().max(500).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('dispense', {
    p_id: p.data.dispenseId,
    p_routing_id: p.data.routingId,
    p_quantity: p.data.quantity,
    p_note: p.data.note ?? null,
  });
}

export async function updateStock(_prev: PharmacyState, form: FormData): Promise<PharmacyState> {
  const p = z
    .object({
      stockId: id,
      pharmacyId: id,
      itemCode: z.string().min(1).max(40),
      band: z.enum(['available', 'low', 'out']),
      price: z.string().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const price = p.data.price?.trim() ? Number(p.data.price) : null;
  if (price !== null && (!Number.isInteger(price) || price < 0)) return { error: 'invalid' };
  return rpc('update_stock', {
    p_id: p.data.stockId,
    p_organization_id: p.data.pharmacyId,
    p_item_code: p.data.itemCode,
    p_band: p.data.band,
    p_price_xaf: price,
    p_observed_at: null,
  });
}
