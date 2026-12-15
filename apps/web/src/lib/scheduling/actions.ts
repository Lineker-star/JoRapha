'use server';

import { defaultLocale, isLocale, type Locale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  bookingResult,
  CHANNELS,
  dateInput,
  noteSchema,
  refusalKey,
  schedulingErrorKey,
  type SchedulingError,
  SLOT_MINUTES,
  timeInput,
} from './rules';

/*
 * Every action runs with the caller's own session. The database (migration 0028) decides who may do what; these
 * actions only check the shape of what was typed and never trust a role sent by the browser.
 */

export interface SchedActionState {
  error?: SchedulingError;
  done?: boolean;
}

const uuid = z.guid();

function localeOf(form: FormData): Locale {
  const value = form.get('locale');
  return typeof value === 'string' && isLocale(value) ? value : defaultLocale;
}

function field(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === 'string' ? value : undefined;
}

function refresh(locale: Locale, ...paths: string[]) {
  for (const path of paths) revalidatePath(`/${locale}${path}`);
}

async function call(fn: string, args: Record<string, unknown>): Promise<SchedActionState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  return error ? { error: schedulingErrorKey(error) } : { done: true };
}

const availabilitySchema = z
  .object({
    ruleId: uuid,
    roleId: uuid,
    channel: z.enum(CHANNELS),
    locationId: uuid.optional(),
    weekday: z.coerce.number().int().min(1).max(7),
    start: timeInput,
    end: timeInput,
    slotMinutes: z.coerce
      .number()
      .int()
      .refine((n) => (SLOT_MINUTES as readonly number[]).includes(n)),
    price: z.coerce.number().int().min(1).max(1_000_000).optional(),
    validFrom: dateInput,
    validTo: dateInput.optional(),
  })
  .refine((v) => v.end > v.start)
  .refine((v) => (v.channel === 'in_person') === Boolean(v.locationId));

/** Clinician proposes weekly hours; a facility admin approves them before patients see them (decision 4). */
export async function proposeAvailability(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const channel = field(form, 'channel');
  const parsed = availabilitySchema.safeParse({
    ruleId: field(form, 'ruleId'),
    roleId: field(form, 'roleId'),
    channel,
    locationId: channel === 'in_person' ? field(form, 'locationId') || undefined : undefined,
    weekday: field(form, 'weekday'),
    start: field(form, 'start'),
    end: field(form, 'end'),
    slotMinutes: field(form, 'slotMinutes'),
    // Video, audio and chat are free until ADR-009 (decision 3): never send a price for them.
    price: channel === 'in_person' ? field(form, 'price') || undefined : undefined,
    validFrom: field(form, 'validFrom'),
    validTo: field(form, 'validTo') || undefined,
  });
  if (!parsed.success) return { error: 'invalid' };
  const v = parsed.data;
  const result = await call('propose_availability', {
    p_rule_id: v.ruleId,
    p_practitioner_role_id: v.roleId,
    p_channel: v.channel,
    p_location_id: v.locationId ?? null,
    p_weekday: v.weekday,
    p_start_time: v.start,
    p_end_time: v.end,
    p_slot_minutes: v.slotMinutes,
    p_price_xaf: v.price ?? null,
    p_valid_from: v.validFrom,
    p_valid_to: v.validTo ?? null,
  });
  if (result.done) refresh(localeOf(form), '/clinician/availability');
  return result;
}

export async function withdrawAvailability(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const id = uuid.safeParse(field(form, 'ruleId'));
  if (!id.success) return { error: 'invalid' };
  const result = await call('withdraw_availability', { p_rule_id: id.data });
  if (result.done) refresh(localeOf(form), '/clinician/availability');
  return result;
}

export async function decideAvailability(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const id = uuid.safeParse(field(form, 'ruleId'));
  const decision = z.enum(['approve', 'reject']).safeParse(field(form, 'decision'));
  if (!decision.success) return { error: 'invalid' };
  const approve = decision.data === 'approve';
  const note = noteSchema.safeParse(field(form, 'note') ?? '');
  if (!id.success || !note.success) return { error: 'invalid' };
  if (!approve && note.data.length < 5) return { error: 'reasonRequired' };
  const result = await call('decide_availability', {
    p_rule_id: id.data,
    p_approve: approve,
    p_note: note.data || null,
  });
  if (result.done) refresh(localeOf(form), '/facility/approvals');
  return result;
}

const STEP_FN = {
  confirm: 'confirm_appointment',
  decline: 'decline_appointment',
  checkIn: 'check_in_appointment',
  start: 'start_consultation',
  complete: 'complete_appointment',
  noShow: 'mark_no_show',
  cancel: 'cancel_appointment',
  patientLeft: 'cancel_appointment',
} as const;

/** One step of an appointment by the clinician (or a cancellation by the patient side). */
export async function appointmentStep(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const id = uuid.safeParse(field(form, 'appointmentId'));
  const step = z
    .enum(Object.keys(STEP_FN) as [keyof typeof STEP_FN])
    .safeParse(field(form, 'step'));
  const note = noteSchema.safeParse(field(form, 'note') ?? '');
  if (!id.success || !step.success || !note.success) return { error: 'invalid' };
  const args: Record<string, unknown> = { p_appointment_id: id.data };
  // Only "patient left" keeps a note (0028 stores it with reason patient_left); it needs at least 5 characters.
  if (step.data === 'patientLeft') {
    if (note.data.length < 5) return { error: 'reasonRequired' };
    args.p_note = note.data;
  }
  const result = await call(STEP_FN[step.data], args);
  if (result.done) refresh(localeOf(form), '/clinician/schedule', '/patient/appointments');
  return result;
}

/**
 * Patient (or caregiver) asks for a slot. The appointment id and idempotency key are created once in the browser
 * and sent again unchanged on a retry, so a lost answer never books twice (OFF-004). The accepted price is the one
 * the person saw: if it changed meanwhile the database refuses with PRICE_CHANGED (decision 3).
 */
export async function requestAppointment(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const parsed = z
    .object({
      appointmentId: uuid,
      idempotencyKey: uuid,
      slotId: uuid,
      patientId: uuid,
      price: z.coerce.number().int().min(0).optional(),
    })
    .safeParse({
      appointmentId: field(form, 'appointmentId'),
      idempotencyKey: field(form, 'idempotencyKey'),
      slotId: field(form, 'slotId'),
      patientId: field(form, 'patientId'),
      price: field(form, 'price') || undefined,
    });
  if (!parsed.success) return { error: 'invalid' };
  const v = parsed.data;
  return book(
    'request_appointment',
    {
      p_appointment_id: v.appointmentId,
      p_idempotency_key: v.idempotencyKey,
      p_slot_id: v.slotId,
      p_patient_id: v.patientId,
      p_accepted_price_xaf: v.price ?? null,
    },
    form,
  );
}

/** Both kinds of request answer the same way: created, or refused with a code. */
async function book(
  fn: 'request_appointment' | 'reschedule_appointment',
  args: Record<string, unknown>,
  form: FormData,
): Promise<SchedActionState> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: schedulingErrorKey(error) };
  const result = bookingResult.safeParse(data);
  if (!result.success) return { error: 'tryAgain' };
  if (result.data.outcome === 'refused') {
    refresh(localeOf(form), '/patient/book');
    return { error: refusalKey(result.data.code ?? '') };
  }
  refresh(localeOf(form), '/patient/appointments', '/patient/book');
  return { done: true };
}

/** Asks for another time with the same clinician. The old appointment stays until the new one is confirmed. */
export async function rescheduleAppointment(
  _prev: SchedActionState,
  form: FormData,
): Promise<SchedActionState> {
  const parsed = z
    .object({
      replacedId: uuid,
      appointmentId: uuid,
      idempotencyKey: uuid,
      slotId: uuid,
      price: z.coerce.number().int().min(0).optional(),
    })
    .safeParse({
      replacedId: field(form, 'replacedId'),
      appointmentId: field(form, 'appointmentId'),
      idempotencyKey: field(form, 'idempotencyKey'),
      slotId: field(form, 'slotId'),
      price: field(form, 'price') || undefined,
    });
  if (!parsed.success) return { error: 'invalid' };
  const v = parsed.data;
  return book(
    'reschedule_appointment',
    {
      p_replaced_appointment_id: v.replacedId,
      p_appointment_id: v.appointmentId,
      p_idempotency_key: v.idempotencyKey,
      p_slot_id: v.slotId,
      p_accepted_price_xaf: v.price ?? null,
    },
    form,
  );
}
