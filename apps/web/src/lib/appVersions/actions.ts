'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import type { AppVersionError } from './load';

/*
 * Minimum supported app versions (playbook 13.2). The database (migration 0056) checks that the caller is a platform
 * admin with two-step sign-in, validates the version and the reason, and writes the audit event.
 */

export interface AppVersionState {
  error?: AppVersionError;
  done?: boolean;
}

export async function setMinimumVersion(
  _prev: AppVersionState,
  form: FormData,
): Promise<AppVersionState> {
  const p = z
    .object({
      app: z.enum(['patient', 'chw']),
      minimumVersion: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/),
      reason: z.string().trim().min(5).max(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('set_app_minimum_version', {
    p_app: p.data.app,
    p_minimum_version: p.data.minimumVersion,
    p_reason: p.data.reason,
  });
  if (error)
    return {
      error:
        error.code === '42501' ? 'notAllowed' : error.code === '22023' ? 'invalid' : 'tryAgain',
    };
  revalidatePath('/[locale]/admin/app-versions', 'page');
  return { done: true };
}
