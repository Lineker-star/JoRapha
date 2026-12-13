import 'server-only';

import type { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { followUpsSchema, worklistSchema } from './rules';

/** null: not allowed or not readable. It must never look like "nothing planned". */
async function read<T>(
  fn: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc(fn, args);
  if (error) return null;
  const parsed = schema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export const loadPatientFollowUps = async (patientId: string) =>
  (await read('patient_follow_ups', { p_patient_id: patientId }, followUpsSchema))?.follow_ups ??
  null;
export const loadMyFollowUps = async (patientId: string) =>
  (await read('my_follow_ups', { p_patient_id: patientId }, followUpsSchema))?.follow_ups ?? null;
export const loadWorklist = (days = 14) =>
  read('follow_up_worklist', { p_days: days }, worklistSchema);
