import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { queueSchema, type QueueEntry, type Thread, threadSchema } from './rules';

export type LoadResult<T> = { data: T } | { error: 'notAllowed' | 'tryAgain' };

/** The message thread of one appointment, for its participants (audited by the database). */
export async function loadThread(appointmentId: string): Promise<LoadResult<Thread>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('consultation_messages', { p_appointment_id: appointmentId });
  if (error) return { error: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  if (data && typeof data === 'object' && 'error' in data) return { error: 'notAllowed' };
  const parsed = threadSchema.safeParse(data);
  return parsed.success ? { data: parsed.data } : { error: 'tryAgain' };
}

/** The clinician's patients for today, waiting first. */
export async function loadQueue(): Promise<LoadResult<{ asOf: string; queue: QueueEntry[] }>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('consultation_queue');
  if (error) return { error: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  const parsed = queueSchema.safeParse(data);
  return parsed.success
    ? { data: { asOf: parsed.data.as_of, queue: parsed.data.queue } }
    : { error: 'tryAgain' };
}
