import { type ContentPackList, parseContentPacks } from '@jorapha/domain';

import { supabase } from './supabase';

/*
 * Health information for the CHW (Step 5.5, OFF-009): the packs approved by clinicians (api.content_packs), kept in the
 * encrypted local database (table reference_cache, row 'health-info') so they can be read during a visit without a
 * network. The whole saved list is replaced at each successful check, so a withdrawn pack disappears; the display rules
 * (expiry, 30-day limit, wrong clock) are the shared ones in @jorapha/domain. Sign-out clears the database, and the copy
 * with it. Recordings are not downloaded in this app.
 */

export const HEALTH_INFO_ROW = 'health-info';

interface Executor {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

/** The saved copy, or null when there is none or it is not a valid list (then nothing is shown from it). */
export function parseSavedHealthInfo(json: string | null | undefined): ContentPackList | null {
  if (!json) return null;
  try {
    return parseContentPacks(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Online only. Keeps the previous copy when the request fails or the answer is not valid. Returns whether it was saved. */
export async function refreshHealthInfo(db: Executor): Promise<boolean> {
  const { data, error } = await supabase.schema('api').rpc('content_packs');
  if (error || !data) return false;
  const info = parseContentPacks(data);
  if (!info) return false;
  const json = JSON.stringify(info);
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO reference_cache (id, json, saved_at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM reference_cache WHERE id = ?)`,
    [HEALTH_INFO_ROW, json, now, HEALTH_INFO_ROW],
  );
  await db.execute(`UPDATE reference_cache SET json = ?, saved_at = ? WHERE id = ?`, [
    json,
    now,
    HEALTH_INFO_ROW,
  ]);
  return true;
}
