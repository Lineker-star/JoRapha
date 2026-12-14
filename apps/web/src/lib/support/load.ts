import 'server-only';

import type { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  incidentsSchema,
  queueSchema,
  type RequestStatus,
  requestsSchema,
  threadSchema,
} from './rules';

/** null: not allowed or not readable. It must never look like an empty list. */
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

export const loadMyRequests = () => read('my_support_requests', {}, requestsSchema);
export const loadThread = (id: string) => read('support_thread', { p_id: id }, threadSchema);
export const loadQueue = (status: RequestStatus) =>
  read('support_queue', { p_status: status }, queueSchema);
export const loadIncidents = () => read('incidents', {}, incidentsSchema);
