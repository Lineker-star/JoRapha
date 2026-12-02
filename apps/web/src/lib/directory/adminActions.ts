'use server';

import { defaultLocale, isLocale } from '@jorapha/i18n';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import type { ActionState } from '@/lib/credentialing/actions';
import { errorKey } from '@/lib/credentialing/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { CHECK_SOURCES } from './status';

const versionSchema = z.string().regex(/^[0-9a-f]{32}$/);
const reasonSchema = z.string().trim().min(3).max(500);

function refreshPage(form: FormData) {
  const locale = form.get('locale');
  revalidatePath(`/${isLocale(locale) ? locale : defaultLocale}/admin/directory`);
}

/** Safety removal: takes effect at once, also while updates are on hold. The database checks the role and MFA. */
export async function removePlace(_prev: ActionState, form: FormData): Promise<ActionState> {
  const place = z.guid().safeParse(form.get('locationId'));
  const reason = reasonSchema.safeParse(form.get('reason'));
  const version = versionSchema.safeParse(form.get('version'));
  if (!place.success || !version.success || form.get('confirm') !== 'yes') {
    return { error: 'tryAgain' };
  }
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('remove_directory_place', {
    p_location_id: place.data,
    p_details_version: version.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  refreshPage(form);
  return { done: true };
}

/** A new check of a removed place, for exactly the details on screen. It does not restore the place. */
export async function recordCheck(_prev: ActionState, form: FormData): Promise<ActionState> {
  const removal = z.guid().safeParse(form.get('removalId'));
  const version = versionSchema.safeParse(form.get('version'));
  const source = z.enum(CHECK_SOURCES).safeParse(form.get('source'));
  if (!removal.success || !version.success || !source.success || form.get('confirm') !== 'yes') {
    return { error: 'tryAgain' };
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('record_directory_check', {
    p_removal_id: removal.data,
    p_details_version: version.data,
    p_source: source.data,
  });
  if (error) return { error: errorKey(error) };
  refreshPage(form);
  return { done: true };
}

/** Ends exactly the removal on screen. The database also requires a check made after it. */
export async function restorePlace(_prev: ActionState, form: FormData): Promise<ActionState> {
  const removal = z.guid().safeParse(form.get('removalId'));
  const reason = reasonSchema.safeParse(form.get('reason'));
  const version = versionSchema.safeParse(form.get('version'));
  if (!removal.success || !version.success || form.get('confirm') !== 'yes') {
    return { error: 'tryAgain' };
  }
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('restore_directory_place', {
    p_removal_id: removal.data,
    p_details_version: version.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  refreshPage(form);
  return { done: true };
}

/** Runs with the caller's own session: the database checks the role and MFA, and that the list is still empty. */
export async function confirmEmptyDirectory(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const holdId = z.guid().safeParse(form.get('holdId'));
  const reason = reasonSchema.safeParse(form.get('reason'));
  if (!holdId.success) return { error: 'tryAgain' };
  if (!reason.success) return { error: 'reasonRequired' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('confirm_empty_directory', {
    p_hold_id: holdId.data,
    p_reason: reason.data,
  });
  if (error) return { error: errorKey(error) };
  refreshPage(form);
  return { done: true };
}
