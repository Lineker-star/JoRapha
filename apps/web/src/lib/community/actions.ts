'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type CommunityError, communityErrorKey } from './rules';

export interface CommunityState {
  error?: CommunityError;
  done?: boolean;
}

const id = z.guid();

export async function setActivity(_prev: CommunityState, form: FormData): Promise<CommunityState> {
  const parsed = z
    .object({
      assignmentId: id,
      activity: z.string().min(2).max(60),
      active: z.enum(['true', 'false']),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('set_chw_activity', {
    p_assignment_id: parsed.data.assignmentId,
    p_activity_code: parsed.data.activity,
    p_active: parsed.data.active === 'true',
  });
  if (error) return { error: communityErrorKey(error) };
  revalidatePath('/[locale]/facility/community', 'page');
  return { done: true };
}

export async function reviewVisit(_prev: CommunityState, form: FormData): Promise<CommunityState> {
  const parsed = z
    .object({
      visitId: id,
      decision: z.enum(['approved', 'follow_up']),
      note: z.string().max(1000).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('review_visit', {
    p_visit_id: parsed.data.visitId,
    p_decision: parsed.data.decision,
    p_note: parsed.data.note ?? null,
  });
  if (error) return { error: communityErrorKey(error) };
  revalidatePath('/[locale]/facility/community/visits', 'page');
  return { done: true };
}

export async function approveContent(
  _prev: CommunityState,
  form: FormData,
): Promise<CommunityState> {
  const parsed = z
    .object({
      kind: z.enum(['form', 'activity']),
      key: z.string().min(2).max(80),
      reference: z.string().max(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: 'tryAgain' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('approve_visit_content', {
    p_kind: parsed.data.kind,
    p_key: parsed.data.key,
    p_reference: parsed.data.reference,
  });
  if (error) return { error: communityErrorKey(error) };
  revalidatePath('/[locale]/admin/visit-content', 'page');
  return { done: true };
}
