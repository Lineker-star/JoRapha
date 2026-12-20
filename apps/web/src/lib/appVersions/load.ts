import 'server-only';

import { appVersionPolicySchema } from '@jorapha/domain';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

export type AppVersionError = 'invalid' | 'notAllowed' | 'tryAgain';

const policyRow = appVersionPolicySchema.extend({ reason: z.string().nullable() });
export type AppVersionPolicyRow = z.infer<typeof policyRow>;

/** Both minimums, or an error: a failed read is never shown as "no minimum". */
export async function loadAppVersionPolicies(): Promise<
  { rows: AppVersionPolicyRow[] } | { error: AppVersionError }
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('app_version_policies');
  if (error) return { error: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  const rows = z.array(policyRow).safeParse(data);
  return rows.success ? { rows: rows.data } : { error: 'tryAgain' };
}
