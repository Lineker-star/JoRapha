'use server';

import {
  coarse,
  type ListedFacility,
  nearbyFacilitySchema,
  SEARCH_RADIUS_KM,
  SERVICE_TYPES,
} from '@jorapha/domain';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { supabaseEnv } from '@/lib/supabase/env';

const searchSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  service: z.enum(SERVICE_TYPES).nullable(),
});

export type DirectoryResult =
  /** now: the server's time, because the visitor's clock can be wrong. */
  { facilities: ListedFacility[]; now: number } | { failed: true } | { limited: true };

/**
 * Public search (no account needed). The position arrives in a POST body, already rounded by the browser; it is
 * rounded again here and in the database, and is never stored, logged or put in a URL. The request carries no
 * session, so a search (for example for maternity care) is never linked to a signed-in person.
 */
export async function searchFacilities(input: {
  lat: number;
  lng: number;
  service: string | null;
}): Promise<DirectoryResult> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { failed: true };
  const here = coarse(parsed.data);
  try {
    const { url, publishableKey } = supabaseEnv();
    const supabase = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.schema('api').rpc('nearby_facilities', {
      lat: here.lat,
      lng: here.lng,
      radius_km: SEARCH_RADIUS_KM,
      service_type: parsed.data.service,
    });
    if (error?.code === 'PT429') return { limited: true };
    // A failed or malformed answer must never look like "no facility near you".
    const rows = error ? null : z.array(nearbyFacilitySchema).safeParse(data);
    return rows?.success ? { facilities: rows.data, now: Date.now() } : { failed: true };
  } catch {
    return { failed: true };
  }
}
