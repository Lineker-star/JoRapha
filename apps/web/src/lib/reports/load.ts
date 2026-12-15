import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type ActivityReport, type ReportError, reportErrorKey, reportSchema } from './activity';

/** The activity report of one facility, or of the whole platform (null). Each call is recorded in the audit trail. */
export async function loadActivityReport(
  organizationId: string | null,
  period: { from: string | null; to: string | null },
): Promise<{ data: ActivityReport } | { error: ReportError }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('activity_report', {
    p_organization_id: organizationId,
    p_from: period.from,
    p_to: period.to,
  });
  if (error) return { error: reportErrorKey(error) };
  const parsed = reportSchema.safeParse(data);
  return parsed.success ? { data: parsed.data } : { error: 'unavailable' };
}
