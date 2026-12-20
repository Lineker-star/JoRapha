import 'server-only';

import { cache } from 'react';
import { z } from 'zod';

import { getAuthState } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const linksSchema = z.object({
  as_caregiver: z.array(
    z.object({
      id: z.string(),
      patient_id: z.string().nullable(),
      kind: z.string().nullable(),
      status: z.string(),
      effective: z.boolean(),
      valid_to: z.string().nullable(),
      scopes: z.array(z.string()),
      name: z.string().nullable(),
      // Since 0055 a helper who may only book also gets the id and name; this says whether the record opens.
      can_view_record: z.boolean().optional().default(false),
    }),
  ),
  // Requests to an adult: only their date, whether or not they matched anyone.
  requests: z.array(z.object({ id: z.string(), requested_at: z.string() })),
  about_me: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['request', 'link']),
      kind: z.string().nullable(),
      scopes: z.array(z.string()),
      valid_to: z.string().nullable().optional(),
      caregiver: z.string(),
    }),
  ),
});

/**
 * The signed-in person, their registration rules and their patient record (null before registration).
 * Never decides on partly loaded data: any read error stops the page.
 */
export const loadMe = cache(async () => {
  const { userId } = await getAuthState();
  const supabase = await createSupabaseServerClient();
  const [policy, person] = await Promise.all([
    supabase
      .schema('patient')
      .from('registration_policy')
      .select('registration_enabled, privacy_notice_version, synthetic')
      .maybeSingle(),
    supabase
      .schema('identity')
      .from('person')
      .select(
        'id, family_name, given_names, birth_date, birth_date_precision, sex, phone, preferred_language, village_or_quarter, district, region',
      )
      .eq('user_account_id', userId ?? '')
      .maybeSingle(),
  ]);
  if (policy.error || person.error) throw new Error('could not read the record');
  const patient = person.data
    ? await supabase
        .schema('patient')
        .from('patient')
        .select('id, jorapha_id')
        .eq('person_id', person.data.id)
        .eq('status', 'active')
        .maybeSingle()
    : { data: null, error: null };
  if (patient.error) throw new Error('could not read the record');
  return {
    version: policy.data?.privacy_notice_version ?? null,
    open: policy.data?.registration_enabled === true,
    synthetic: policy.data?.synthetic === true,
    me: patient.data && person.data ? { ...patient.data, person: person.data } : null,
  };
});

export async function loadCareLinks() {
  const supabase = await createSupabaseServerClient();
  const links = await supabase.schema('api').rpc('my_care_links');
  const parsed = linksSchema.safeParse(links.data);
  if (links.error || !parsed.success) throw new Error('could not read the record');
  return parsed.data;
}
