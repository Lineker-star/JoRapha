import 'server-only';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  incidentsSchema,
  overviewSchema,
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
/** 'not_allowed': no such request for this person. null: it could not be read, which the page must say. */
export const loadThread = async (id: string) => {
  if (!z.guid().safeParse(id).success) return 'not_allowed' as const;
  const refused = z
    .object({ error: z.literal('not_allowed') })
    .transform(() => 'not_allowed' as const);
  return read('support_thread', { p_id: id }, z.union([refused, threadSchema]));
};
export const loadOverview = () => read('support_overview', {}, overviewSchema);
export const loadQueue = (status: RequestStatus) =>
  read('support_queue', { p_status: status }, queueSchema);
export const loadIncidents = () => read('incidents', {}, incidentsSchema);
