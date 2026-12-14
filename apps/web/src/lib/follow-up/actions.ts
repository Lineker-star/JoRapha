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
  const key = error && followUpErrorKey(error);
  // Saved or closed already: show the list as it is now, next to the message.
  if (!key || key.startsWith('already')) revalidatePath('/[locale]', 'layout');
  if (key) return { error: key };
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

/** Closed by mistake: a linked new entry takes its place, with the reason (RULE-04). */
export async function correctFollowUp(_prev: Prev, form: FormData): Promise<FollowUpState> {
  const p = z
    .object({ correctionId: id, followUpId: id, dueOn: day, reason: z.string().trim().max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  if (p.data.reason.length < 5) return { error: 'reason' };
  return rpc('correct_follow_up', {
    p_id: p.data.correctionId,
    p_corrects_id: p.data.followUpId,
    p_due_on: p.data.dueOn,
    p_reason: p.data.reason,
  });
}

/** A facility admin gives a visit to a colleague of the clinician who left. */
export async function assignFollowUp(_prev: Prev, form: FormData): Promise<FollowUpState> {
  const p = z.object({ followUpId: id, roleId: id }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  return rpc('assign_follow_up', {
    p_id: p.data.followUpId,
    p_practitioner_role_id: p.data.roleId,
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
