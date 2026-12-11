import type { FormField } from '@jorapha/domain';

import { supabase } from './supabase';

/**
 * Reference data for visits (Step 4.3): approved forms, the CHW's activities, facility phones with their last update
 * and the review state of recent own visits. Fetched online with api.chw_reference and kept in the encrypted local
 * database (table reference_cache), so visits can be recorded offline. Shown with its date (RULE-08).
 */
export interface ReferenceForm {
  id: string;
  code: string;
  version: number;
  title_fr: string;
  title_en: string;
  fields: FormField[];
  education_fr: string | null;
  education_en: string | null;
}
export interface ReferenceActivity {
  catchment_id: string;
  code: string;
  label_fr: string;
  label_en: string;
  form_code: string;
}
export interface ReferenceOrganization {
  id: string;
  name: string;
  phone: string | null;
  updated_at: string;
  /** Catchments this organization serves for the CHW (migration 0035). */
  catchment_ids?: string[];
}

/** The facility of the household's catchment, or null (the app then shows the fallback, never a guess). */
export function organizationFor(
  reference: Reference,
  catchmentId: string,
): ReferenceOrganization | null {
  return reference.organizations.find((o) => (o.catchment_ids ?? []).includes(catchmentId)) ?? null;
}
export interface Reference {
  as_of: string;
  forms: ReferenceForm[];
  activities: ReferenceActivity[];
  organizations: ReferenceOrganization[];
  my_visits: {
    id: string;
    review_status: 'submitted' | 'approved' | 'follow_up';
    review_note: string | null;
  }[];
}

interface Executor {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

export function parseReference(json: string | null | undefined): Reference | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as Partial<Reference>;
    if (!Array.isArray(value.forms) || !Array.isArray(value.activities)) return null;
    return {
      as_of: String(value.as_of ?? ''),
      forms: value.forms,
      activities: value.activities,
      organizations: Array.isArray(value.organizations) ? value.organizations : [],
      my_visits: Array.isArray(value.my_visits) ? value.my_visits : [],
    };
  } catch {
    return null;
  }
}

/** The newest form of an activity (the server accepts the version that was downloaded). */
export function formFor(reference: Reference, activity: ReferenceActivity): ReferenceForm | null {
  const forms = reference.forms.filter((f) => f.code === activity.form_code);
  return forms.sort((a, b) => b.version - a.version)[0] ?? null;
}

/** Online only. Keeps the previous copy when the request fails. Returns whether it was refreshed. */
export async function refreshReference(db: Executor): Promise<boolean> {
  const { data, error } = await supabase.schema('api').rpc('chw_reference');
  if (error || !data) return false;
  const json = JSON.stringify(data);
  if (!parseReference(json)) return false;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO reference_cache (id, json, saved_at) SELECT 'current', ?, ? WHERE NOT EXISTS (SELECT 1 FROM reference_cache WHERE id = 'current')`,
    [json, now],
  );
  await db.execute(`UPDATE reference_cache SET json = ?, saved_at = ? WHERE id = 'current'`, [
    json,
    now,
  ]);
  return true;
}
