'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type FollowUpError, followUpErrorKey, PROGRAMMES } from './rules';

export interface FollowUpState {
  error?: FollowUpError;
  done?: boolean;
}
type Prev = { error?: string; done?: boolean };

const id = z.guid();
const day = z.iso.date();

async function rpc(fn: string, args: Record<string, unknown>): Promise<FollowUpState> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc(fn, args);
  if (error) return { error: followUpErrorKey(error) };
  revalidatePath('/[locale]', 'layout');
  return { done: true };
}

export async function planFollowUp(_prev: Prev, form: FormData): Promise<FollowUpState> {
  const p = z
    .object({
      followUpId: id,
      encounterId: id,
      programme: z.enum(PROGRAMMES),
      title: z.string().trim().min(3).max(120),
      dueOn: day,
      instructions: z.string().trim().max(500),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('plan_follow_up', {
    p_id: p.data.followUpId,
    p_encounter_id: p.data.encounterId,
    p_programme: p.data.programme,
    p_title: p.data.title,
    p_due_on: p.data.dueOn,
    p_instructions: p.data.instructions || null,
  });
}

export async function finishFollowUp(_prev: Prev, form: FormData): Promise<FollowUpState> {
  const p = z
    .object({ followUpId: id, doneOn: day, note: z.string().trim().max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('close_follow_up', {
    p_id: p.data.followUpId,
    p_outcome: 'done',
    p_done_on: p.data.doneOn,
    p_note: p.data.note || null,
  });
}

export async function cancelFollowUp(_prev: Prev, form: FormData): Promise<FollowUpState> {
  const p = z
    .object({ followUpId: id, note: z.string().trim().max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  if (p.data.note.length < 5) return { error: 'reason' };
  return rpc('close_follow_up', {
    p_id: p.data.followUpId,
    p_outcome: 'cancelled',
    p_note: p.data.note,
  });
}
