import 'server-only';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  type LabOption,
  type LabRequest,
  type Laboratory,
  laboratorySchema,
  optionSchema,
  requestSchema,
  requestsSchema,
  worklistSchema,
} from './rules';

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

export const loadMyLaboratories = () => call('my_laboratories', {}, z.array(laboratorySchema));
export const loadTestOptions = () =>
  call('lab_test_options', {}, z.array(optionSchema)) as Promise<Loaded<LabOption[]>>;
export async function loadWorklist(
  labId: string,
  status: 'open' | 'all',
): Promise<Loaded<LabRequest[]>> {
  const r = await call(
    'lab_worklist',
    { p_organization_id: labId, p_status: status },
    worklistSchema,
  );
  return r.ok ? { ok: true, value: r.value.requests } : r;
}
export async function loadClinicianResults(patientId: string): Promise<Loaded<LabRequest[]>> {
  const r = await call('clinician_lab_results', { p_patient_id: patientId }, requestsSchema);
  return r.ok ? { ok: true, value: r.value.requests } : r;
}
export async function loadMyResults(patientId: string): Promise<Loaded<LabRequest[]>> {
  const r = await call('my_lab_results', { p_patient_id: patientId }, requestsSchema);
  return r.ok ? { ok: true, value: r.value.requests } : r;
}
export const loadLabel = (requestId: string) =>
  call('lab_label', { p_request_id: requestId }, requestSchema);

export interface CatalogueItem {
  id: string;
  code: string;
  name_fr: string;
  name_en: string;
  specimen_type: string;
  sensitive: boolean;
  price_xaf: number | null;
  price_updated_at: string | null;
  status: string;
}
export type { Laboratory };

const catalogueItem = z.object({
  id: z.guid(),
  code: z.string(),
  name_fr: z.string(),
  name_en: z.string(),
  specimen_type: z.string(),
  sensitive: z.boolean(),
  price_xaf: z.number().nullable(),
  price_updated_at: z.string().nullable(),
  status: z.string(),
});
export const loadCatalogue = (labId: string) =>
  call('lab_catalogue', { p_organization_id: labId }, z.array(catalogueItem)) as Promise<
    Loaded<CatalogueItem[]>
  >;
export const loadTeam = (labId: string) =>
  call(
    'lab_team',
    { p_organization_id: labId },
    z.array(z.object({ user_id: z.guid(), name: z.string().nullable(), validator: z.boolean() })),
  );
