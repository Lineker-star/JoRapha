'use server';

import { defaultLocale, isLocale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

export type BreakGlassError =
  'notAllowed' | 'reviewerInvolved' | 'alreadyDecided' | 'reasonRequired' | 'tryAgain';

export interface BreakGlassState {
  error?: BreakGlassError;
  done?: boolean;
}

/** A platform administrator reviews one break-glass use (migration 0026). The database checks who may do it. */
export async function reviewBreakGlass(
  _: BreakGlassState,
  form: FormData,
): Promise<BreakGlassState> {
  const locale = form.get('locale');
  const parsed = z
    .object({
      id: z.guid(),
      outcome: z.enum(['appropriate', 'needs_follow_up']),
      note: z.string().trim().min(3).max(500),
    })
    .safeParse({ id: form.get('id'), outcome: form.get('outcome'), note: form.get('note') });
  if (!parsed.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('review_break_glass', {
    p_care_relationship_id: parsed.data.id,
    p_outcome: parsed.data.outcome,
    p_note: parsed.data.note,
  });
  revalidatePath(
    `/${typeof locale === 'string' && isLocale(locale) ? locale : defaultLocale}/admin/break-glass`,
  );
  if (!error) return { done: true };
  switch (error.message) {
    case 'REVIEWER_INVOLVED':
      return { error: 'reviewerInvolved' };
    case 'ALREADY_DECIDED':
      return { error: 'alreadyDecided' };
    case 'REASON_REQUIRED':
      return { error: 'reasonRequired' };
    default:
      return { error: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  }
}
