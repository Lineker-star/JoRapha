'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ContentState } from '@/lib/content/actions';
import { contentErrorKey } from '@/lib/content/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { askSchema, type AssistantReply, replySchema } from './rules';

/*
 * AI assistant (Step 6.1). The app never calls a model provider: the question goes to the ai-gateway Edge Function
 * with the caller's own session. Nothing is stored or logged here.
 */
export async function askAssistant(form: FormData): Promise<AssistantReply | { invalid: true }> {
  const optional = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' && v !== '' ? v : null;
  };
  const p = askSchema.safeParse({
    task: form.get('task'),
    locale: form.get('locale'),
    question: form.get('question') ?? '',
    symptoms: form.getAll('symptoms'),
    documentId: optional('documentId'),
    patientId: optional('patientId'),
  });
  if (!p.success) return { invalid: true };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.functions.invoke<unknown>('ai-gateway', { body: p.data });
  const reply = replySchema.safeParse(data);
  // Danger signs do not depend on this answer: the form checks them on the device first.
  if (error || !reply.success) return { outcome: 'unavailable' };
  return reply.data;
}

async function control(fn: string, args: Record<string, unknown>): Promise<ContentState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: contentErrorKey(error.message) };
  revalidatePath('/[locale]/admin/assistant', 'page');
  revalidatePath('/[locale]/clinician/assistant', 'page');
  return { done: true };
}

/** The kill switch. The database decides who may turn it on or off. */
export async function setFlag(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      key: z.enum(['ai_gateway', 'ai_explain_document']),
      enabled: z.enum(['true', 'false']),
      reason: z.string().trim().min(5).max(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return control('set_feature_flag', {
    p_key: p.data.key,
    p_enabled: p.data.enabled === 'true',
    p_reason: p.data.reason,
  });
}

/** A clinical reviewer releases a clinical stop; an admin, another person, can then turn the feature on. */
export async function releaseHold(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      key: z.enum(['ai_gateway', 'ai_explain_document']),
      reason: z.string().trim().min(5).max(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return control('release_clinical_hold', { p_key: p.data.key, p_reason: p.data.reason });
}

export async function approvePolicy(_prev: ContentState, form: FormData): Promise<ContentState> {
  const p = z
    .object({
      version: z.coerce.number().int().min(1),
      reference: z.string().trim().min(3).max(300),
      confirmed: z.literal('yes'),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return control('approve_prompt_policy', {
    p_version: p.data.version,
    p_reference: p.data.reference,
    p_confirmed: true,
  });
}
