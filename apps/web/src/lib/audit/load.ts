import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  type AuditFilters,
  type AuditReview,
  periodOf,
  type ReviewError,
  reviewErrorKey,
  reviewSchema,
} from './review';

/** One page of the audit trail. Each call is itself recorded in the trail. */
export async function loadAuditReview(
  filters: AuditFilters,
): Promise<{ data: AuditReview } | { error: ReviewError }> {
  const supabase = await createSupabaseServerClient();
  const period = periodOf(filters);
  const { data, error } = await supabase.schema('api').rpc('audit_review', {
    p_from: period.from,
    p_to: period.to,
    p_action: filters.action,
    p_outcome: filters.outcome,
    p_actor_role: filters.role,
    p_patient_jorapha_id: filters.patient,
    p_before: filters.before,
    p_before_id: filters.beforeId,
  });
  if (error) return { error: reviewErrorKey(error) };
  const parsed = reviewSchema.safeParse(data);
  return parsed.success ? { data: parsed.data } : { error: 'unavailable' };
}
