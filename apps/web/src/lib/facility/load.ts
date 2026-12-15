import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type FacilityPlaces, facilityPlacesSchema, type PlaceQueue, queueSchema } from './profile';

/** null: not allowed or not readable. It must never look like a facility without places. */
export async function loadFacilityPlaces(organizationId: string): Promise<FacilityPlaces | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_facility_places', { p_organization_id: organizationId });
  if (error) return null;
  const parsed = facilityPlacesSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export async function loadPlaceQueue(): Promise<PlaceQueue | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('place_change_queue');
  if (error) return null;
  const parsed = queueSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
