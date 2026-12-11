import 'server-only';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  type Chart,
  chartSchema,
  CODE_SYSTEM,
  contextSchema,
  type EncounterContext,
  type EntryKind,
} from './rules';

export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'notAllowed' | 'mfa' };

/** The encounter a clinician opens, or "not allowed" (the database logs the refusal). Throws on a failed read. */
export async function loadEncounterContext(encounterId: string): Promise<Loaded<EncounterContext>> {
  if (!z.guid().safeParse(encounterId).success) return { ok: false, reason: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('encounter_context', { p_encounter_id: encounterId });
  if (error) throw new Error('could not read the encounter');
  if (data && typeof data === 'object' && 'error' in data) {
    return {
      ok: false,
      reason: (data as { error: string }).error === 'mfa_required' ? 'mfa' : 'notAllowed',
    };
  }
  return { ok: true, value: contextSchema.parse(data) };
}

/** One audited chart read (api.patient_chart). A refusal is "not allowed"; a failed read throws. */
export async function loadChart(
  patientId: string,
  purpose: 'care' | 'own_record' | 'caregiver',
): Promise<Loaded<Chart>> {
  if (!z.guid().safeParse(patientId).success) return { ok: false, reason: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('patient_chart', { p_patient_id: patientId, p_purpose: purpose });
  if (error) throw new Error('could not read the chart');
  if (!data || (typeof data === 'object' && 'error' in data))
    return { ok: false, reason: 'notAllowed' };
  return { ok: true, value: chartSchema.parse(data) };
}

export interface CodeOption {
  code: string;
  display_fr: string;
  display_en: string;
  value_type: 'quantity' | 'result' | null;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
}

/** The governed code list of every entry kind (small lists: loaded whole for accessible select menus). */
export async function loadCodeLists(): Promise<Record<EntryKind, CodeOption[]>> {
  const supabase = await createSupabaseServerClient();
  const kinds = Object.keys(CODE_SYSTEM) as EntryKind[];
  const lists = await Promise.all(
    kinds.map(async (kind) => {
      const { data, error } = await supabase
        .schema('api')
        .rpc('code_options', { p_system: CODE_SYSTEM[kind], p_limit: 200 });
      if (error) throw new Error('could not read the code lists');
      return [kind, data as CodeOption[]] as const;
    }),
  );
  return Object.fromEntries(lists) as Record<EntryKind, CodeOption[]>;
}
