import 'server-only';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { queueSchema, routingItemSchema, stockSchema } from './rules';

export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'notAllowed' | 'tryAgain' };

async function call<T>(
  fn: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<Loaded<T>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { ok: false, reason: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  if (data && typeof data === 'object' && 'error' in data)
    return { ok: false, reason: 'notAllowed' };
  const parsed = schema.safeParse(data);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, reason: 'tryAgain' };
}

export const loadMyPharmacies = () =>
  call(
    'my_pharmacies',
    {},
    z.array(z.object({ id: z.guid(), name: z.string(), is_staff: z.boolean() })),
  );
export const loadParticipating = () =>
  call(
    'participating_pharmacies',
    {},
    z.array(z.object({ id: z.guid(), name: z.string(), phone: z.string().nullable() })),
  );
export const loadQueue = (pharmacyId: string, status: 'open' | 'all') =>
  call('pharmacy_queue', { p_organization_id: pharmacyId, p_status: status }, queueSchema);
export const loadRouting = (patientId: string) =>
  call(
    'my_prescription_routing',
    { p_patient_id: patientId },
    z.object({ items: z.array(routingItemSchema) }),
  );
export const loadStock = (args: { pharmacyId?: string; itemCode?: string }) =>
  call(
    'pharmacy_stock',
    { p_organization_id: args.pharmacyId ?? null, p_item_code: args.itemCode ?? null },
    stockSchema,
  );
