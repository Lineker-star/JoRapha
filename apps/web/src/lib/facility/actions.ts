'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionState } from '@/components/ui/ActionForm';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { CHECK_SOURCES, hoursFromForm, normalPhone, placeErrorKey, REFUSALS } from './profile';

const id = z.guid();
const version = z.string().regex(/^[0-9a-f]{32}$/);
const coordinate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : Number(v.replace(',', '.'))))
  .pipe(z.number().finite().nullable());

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionState> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: placeErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  // Saved, and no platform admin could be told.
  if (z.object({ told: z.literal(0) }).safeParse(data).success)
    return { done: true, info: 'nobodyTold' };
  return { done: true };
}

/** The whole set of details as the facility declares them today. The id is made in the browser (OFF-004). */
export async function proposePlaceChange(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      changeId: id,
      placeId: id,
      version,
      phone: z.string().trim().min(5).max(30),
      address: z.string().trim().min(3).max(300),
      town: z.string().trim().min(2).max(100),
      lat: coordinate,
      lng: coordinate,
    })
    .safeParse({
      changeId: form.get('changeId'),
      placeId: form.get('placeId'),
      version: form.get('version'),
      phone: form.get('phone'),
      address: form.get('address'),
      town: form.get('town'),
      lat: form.get('lat') ?? '',
      lng: form.get('lng') ?? '',
    });
  if (!p.success || (p.data.lat === null) !== (p.data.lng === null)) return { error: 'invalid' };
  const hours = hoursFromForm((name) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : '';
  });
  if (hours === 'incomplete') return { error: 'hoursIncomplete' };
  return rpc('propose_place_change', {
    p_id: p.data.changeId,
    p_location_id: p.data.placeId,
    p_version: p.data.version,
    p_phone: normalPhone(p.data.phone),
    p_address: p.data.address,
    p_town: p.data.town,
    p_hours: hours,
    p_lat: p.data.lat,
    p_lng: p.data.lng,
  });
}

/** Takes the place out of search and new bookings at once. A resend changes nothing. */
export async function closePlace(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = id.safeParse(form.get('placeId'));
  if (!p.success || form.get('confirm') !== 'yes') return { error: 'invalid' };
  return rpc('close_place', { p_location_id: p.data });
}

export async function withdrawPlaceChange(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const p = id.safeParse(form.get('changeId'));
  if (!p.success) return { error: 'tryAgain' };
  return rpc('withdraw_place_change', { p_id: p.data });
}

/** Approve: a new check of the details on screen, with its source ("hours" = the hours alone, no new check). */
export async function approvePlaceChange(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      changeId: id,
      version,
      source: z.enum([...CHECK_SOURCES, 'hours']),
      confirm: z.literal('yes'),
      positionOk: z.literal('yes').optional(),
    })
    .safeParse({
      changeId: form.get('changeId'),
      version: form.get('version'),
      source: form.get('source'),
      confirm: form.get('confirm'),
      positionOk: form.get('positionOk') ?? undefined,
    });
  if (!p.success) return { error: 'invalid' };
  return rpc('decide_place_change', {
    p_id: p.data.changeId,
    p_version: p.data.version,
    p_approve: true,
    p_source: p.data.source === 'hours' ? null : p.data.source,
    p_position_ok: p.data.positionOk === 'yes',
  });
}

export async function refusePlaceChange(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({ changeId: id, refusal: z.enum(REFUSALS) })
    .safeParse({ changeId: form.get('changeId'), refusal: form.get('refusal') });
  if (!p.success) return { error: 'invalid' };
  return rpc('decide_place_change', {
    p_id: p.data.changeId,
    p_version: null,
    p_approve: false,
    p_refusal: p.data.refusal,
  });
}
