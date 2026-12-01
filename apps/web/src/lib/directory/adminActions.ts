'use server';

import { defaultLocale, isLocale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionState } from '@/lib/credentialing/actions';
import { errorKey } from '@/lib/credentialing/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Runs with the caller's own session: the database checks the role and MFA, and that the list is still empty. */
export async function confirmEmptyDirectory(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const holdId = z.guid().safeParse(form.get('holdId'));
  const reason = z.string().trim().min(3).max(500).safeParse(form.get('reason'));
  if (!holdId.success) return { error: 'tryAgain' };
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('confirm_empty_directory', {
    p_hold_id: holdId.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  const locale = form.get('locale');
  revalidatePath(`/${isLocale(locale) ? locale : defaultLocale}/admin/directory`);
  return { done: true };
}
