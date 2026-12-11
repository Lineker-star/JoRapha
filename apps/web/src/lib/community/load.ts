import 'server-only';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type Overview, overviewSchema, type Visit, visitsSchema } from './rules';

export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'notAllowed' | 'tryAgain' };

export async function loadOverview(): Promise<Loaded<Overview>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('supervisor_overview');
  if (error) return { ok: false, reason: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  const parsed = overviewSchema.safeParse(data);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, reason: 'tryAgain' };
}

export async function loadVisits(
  status: 'open' | 'all',
): Promise<Loaded<{ visits: Visit[]; total: number; hasMore: boolean }>> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('supervisor_visits', { p_status: status, p_limit: 100 });
  if (error) return { ok: false, reason: error.code === '42501' ? 'notAllowed' : 'tryAgain' };
  const parsed = visitsSchema.safeParse(data);
  return parsed.success
    ? {
        ok: true,
        value: {
          visits: parsed.data.visits,
          total: parsed.data.total,
          hasMore: parsed.data.has_more,
        },
      }
    : { ok: false, reason: 'tryAgain' };
}

export interface DraftContent {
  forms: {
    id: string;
    code: string;
    version: number;
    title_fr: string;
    title_en: string;
    status: string;
    fields: unknown[];
  }[];
  activities: {
    code: string;
    label_fr: string;
    label_en: string;
    form_code: string;
    status: string;
  }[];
}

/** Drafts and approved items for the platform admin (RLS: drafts only with two-step sign-in). */
export async function loadVisitContent(): Promise<Loaded<DraftContent>> {
  const supabase = await createSupabaseServerClient();
  const [forms, activities] = await Promise.all([
    supabase
      .schema('content')
      .from('form_definition')
      .select('id, code, version, title_fr, title_en, status, fields')
      .order('code'),
    supabase
      .schema('community')
      .from('activity_type')
      .select('code, label_fr, label_en, form_code, status')
      .order('code'),
  ]);
  if (forms.error || activities.error) return { ok: false, reason: 'tryAgain' };
  return {
    ok: true,
    value: {
      forms: forms.data as DraftContent['forms'],
      activities: activities.data as DraftContent['activities'],
    },
  };
}
