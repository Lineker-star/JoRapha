import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type FacilityPlaces, facilityPlacesSchema, type PlaceQueue, queueSchema } from './profile';
import {
  type ApplicationQueue,
  applicationQueueSchema,
  type FacilityApplication,
  myApplicationsSchema,
} from './registration';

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

/** null: not readable. It must never look like "you have not applied". */
export async function loadMyApplications(): Promise<FacilityApplication[] | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('my_facility_applications');
  if (error) return null;
  const parsed = myApplicationsSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export async function loadApplicationQueue(): Promise<ApplicationQueue | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('facility_application_queue');
  if (error) return null;
  const parsed = applicationQueueSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}
