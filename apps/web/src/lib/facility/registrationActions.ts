'use server';

import { FACILITY_TYPES, SERVICE_TYPES } from '@jorapha/domain';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionState } from '@/components/ui/ActionForm';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { hoursFromForm, normalPhone } from './profile';
import {
  OWNERSHIPS,
  REGIONS,
  REGISTRATION_REFUSALS,
  REGISTRATION_SOURCES,
  registrationErrorKey,
} from './registration';

const id = z.guid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const coordinate = z
  .string()
  .trim()
  .min(1)
  .transform((v) => Number(v.replace(',', '.')))
  .pipe(z.number().finite());

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionState> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: registrationErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  if (z.object({ told: z.literal(0) }).safeParse(data).success)
    return { done: true, info: 'nobodyTold' };
  if (z.object({ status: z.literal('wrong_code') }).safeParse(data).success)
    return { error: 'wrongCode' };
  if (z.object({ listed: z.literal(false) }).safeParse(data).success)
    return { done: true, info: 'notListed' };
  return { done: true };
}

/** One facility and one place. The id is made in the browser and kept for a retry (OFF-004). */
export async function applyFacility(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      applicationId: id,
      contactName: text(2, 200),
      contactRole: text(2, 100),
      kind: z.enum(FACILITY_TYPES),
      ownership: z.enum(OWNERSHIPS),
      name: text(2, 200),
      licence: text(2, 100),
      phone: text(5, 30),
      address: text(3, 300),
      town: text(2, 100),
      region: z.enum(REGIONS),
      lat: coordinate,
      lng: coordinate,
      services: z.array(z.enum(SERVICE_TYPES)).min(1),
    })
    .safeParse({ ...Object.fromEntries(form), services: form.getAll('services') });
  if (!p.success) return { error: 'invalid' };
  const hours = hoursFromForm((name) => {
    const v = form.get(name);
    return typeof v === 'string' ? v : '';
  });
  if (hours === 'incomplete') return { error: 'hoursIncomplete' };
  const a = p.data;
  return rpc('apply_facility', {
    p_id: a.applicationId,
    p_contact_name: a.contactName,
    p_contact_role: a.contactRole,
    p_kind: a.kind,
    p_ownership: a.ownership,
    p_name: a.name,
    p_licence_number: a.licence,
    p_phone: normalPhone(a.phone),
    p_address: a.address,
    p_town: a.town,
    p_region: a.region,
    p_lat: a.lat,
    p_lng: a.lng,
    p_services: a.services,
    p_hours: hours,
  });
}

export async function withdrawApplication(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const p = id.safeParse(form.get('applicationId'));
  if (!p.success) return { error: 'tryAgain' };
  return rpc('withdraw_facility_application', { p_id: p.data });
}

/** Creates the facility, its place, its services and its administrator. */
export async function approveApplication(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      applicationId: id,
      source: z.enum(REGISTRATION_SOURCES),
      licenceSource: text(3, 300),
      code: z.string().regex(/^\d{6}$/),
      positionOk: z.literal('yes'),
      detailsOk: z.literal('yes'),
      differentOk: z.literal('yes').optional(),
    })
    .safeParse({
      ...Object.fromEntries(form),
      // People read it out in groups: "123 456".
      code: String(form.get('code') ?? '').replace(/\D/g, ''),
    });
  if (!p.success) return { error: 'confirmationRequired' };
  return rpc('decide_facility_application', {
    p_id: p.data.applicationId,
    p_approve: true,
    p_source: p.data.source,
    p_licence_source: p.data.licenceSource,
    p_code: p.data.code,
    p_position_confirmed: true,
    p_details_confirmed: true,
    p_different_confirmed: p.data.differentOk === 'yes',
  });
}

export async function refuseApplication(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({ applicationId: id, refusal: z.enum(REGISTRATION_REFUSALS) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('decide_facility_application', {
    p_id: p.data.applicationId,
    p_approve: false,
    p_refusal: p.data.refusal,
  });
}
