'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionState } from '@/components/ui/ActionForm';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  CATEGORIES,
  fromDouala,
  INCIDENT_KINDS,
  INCIDENT_STATUSES,
  SEVERITIES,
  supportErrorKey,
} from './rules';

const id = z.guid();
const body = z.string().trim().min(2).max(2000);

async function rpc(fn: string, args: Record<string, unknown>): Promise<ActionState> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: supportErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  // The person wrote again while the team was answering.
  if (data === 'newer') return { done: true, info: 'newer' };
  // A request or an incident that somebody had to hear about, and there is nobody to tell.
  if (z.object({ told: z.literal(0) }).safeParse(data).success)
    return { done: true, info: 'nobodyTold' };
  return { done: true };
}

/** The request and its first message share the id made in the browser: a retry opens nothing new (OFF-004). */
export async function openRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      requestId: id,
      category: z.enum(CATEGORIES),
      subject: z.string().trim().min(3).max(120),
      body,
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('open_support_request', {
    p_id: p.data.requestId,
    p_message_id: p.data.requestId,
    p_category: p.data.category,
    p_subject: p.data.subject,
    p_body: p.data.body,
  });
}

export async function replyToRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      messageId: id,
      requestId: id,
      body,
      internal: z.literal('yes').optional(),
      lastSeenId: id.optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('reply_support_request', {
    p_message_id: p.data.messageId,
    p_request_id: p.data.requestId,
    p_body: p.data.body,
    p_internal: p.data.internal === 'yes',
    p_last_seen_id: p.data.lastSeenId ?? null,
  });
}

export async function closeRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z.object({ requestId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('close_support_request', { p_id: p.data.requestId });
}

export async function takeRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z.object({ requestId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('take_support_request', { p_id: p.data.requestId });
}

/** Support then no longer sees the request: back to the list. */
export async function passRequest(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z.object({ requestId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .schema('api')
    .rpc('pass_support_request', { p_id: p.data.requestId });
  return error ? { error: supportErrorKey(error) } : { done: true, goTo: '/admin/support' };
}

export async function hideMessage(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({ messageId: id, reason: z.string().trim().min(5).max(200) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('hide_support_message', { p_message_id: p.data.messageId, p_reason: p.data.reason });
}

export async function hideSubject(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({ requestId: id, reason: z.string().trim().min(5).max(200) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('hide_support_subject', { p_id: p.data.requestId, p_reason: p.data.reason });
}

export async function openIncident(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      incidentId: id,
      requestId: id.optional(),
      kind: z.enum(INCIDENT_KINDS),
      severity: z.enum(SEVERITIES),
      title: z.string().trim().min(3).max(120),
      body: z.string().trim().min(5).max(2000),
      noticedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const noticed = fromDouala(p.data.noticedAt);
  if (Number.isNaN(noticed.getTime())) return { error: 'invalid' };
  return rpc('open_incident', {
    p_id: p.data.incidentId,
    p_entry_id: p.data.incidentId,
    p_kind: p.data.kind,
    p_severity: p.data.severity,
    p_title: p.data.title,
    p_body: p.data.body,
    p_noticed_at: noticed.toISOString(),
    p_request_id: p.data.requestId ?? null,
  });
}

export async function addIncidentEntry(_prev: ActionState, form: FormData): Promise<ActionState> {
  const p = z
    .object({
      entryId: id,
      incidentId: id,
      kind: z.enum(INCIDENT_KINDS),
      status: z.enum(INCIDENT_STATUSES),
      severity: z.enum(SEVERITIES),
      body: z.string().trim().min(5).max(2000),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('add_incident_entry', {
    p_entry_id: p.data.entryId,
    p_incident_id: p.data.incidentId,
    p_body: p.data.body,
    p_kind: p.data.kind,
    p_status: p.data.status,
    p_severity: p.data.severity,
  });
}
