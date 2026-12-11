import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Facilities where the signed-in person is an active facility admin (the database checks again on every call). */
export async function myAdminFacilities(userId: string): Promise<{ id: string; name: string }[]> {
  const supabase = await createSupabaseServerClient();
  const m = await supabase
    .schema('identity')
    .from('membership')
    .select('organization_id')
    .eq('user_account_id', userId)
    .eq('role', 'facility_admin')
    .eq('status', 'active');
  if (m.error) throw new Error('could not read the memberships');
  const ids = [...new Set(m.data.map((x) => x.organization_id as string))];
  if (!ids.length) return [];
  const o = await supabase
    .schema('provider')
    .from('organization')
    .select('id, name')
    .in('id', ids)
    .order('name');
  if (o.error) throw new Error('could not read the facilities');
  return o.data as { id: string; name: string }[];
}
