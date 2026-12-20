import { type Answers, type FormField, formDangerSigns } from '@jorapha/domain';

import type { ReferenceForm } from './reference';

/*
 * A visit the server refused keeps its answers on this phone (sync_conflict_copy, encrypted, 30 days), so the CHW can
 * show them to a supervisor or record the visit again. Before, the answers left the phone with the upload queue and
 * were lost. A kept visit blocks sign-out like any other kept copy, until the CHW removes it.
 */

export interface KeptVisit {
  /** Row id in sync_conflict_copy (the operation id). */
  id: string;
  visitId: string;
  householdName: string | null;
  reasonCode: string | null;
  keptAt: string;
  formId: string | null;
  answers: Answers;
  referral: boolean;
  visitedAt: string | null;
  /** Danger-sign keys saved with the visit on this phone (visit_log), used when the form is not known. */
  savedDangerSigns: string[];
}

/** Kept copies are removed automatically 30 days after they were kept. */
export const KEPT_DAYS = 30;

export interface KeptVisitRow {
  id: string;
  entity_id: string;
  payload: string | null;
  reason_code: string | null;
  created_at: string;
  household_name: string | null;
  /** The household's own name, when the visit log has already expired. */
  household_fallback?: string | null;
  danger_signs?: string | null;
}

/** A row of sync_conflict_copy for a visit, or null when it cannot be read (it is then still listed by its id). */
export function parseKeptVisit(row: KeptVisitRow): KeptVisit {
  let payload: Record<string, unknown> = {};
  try {
    const value: unknown = row.payload ? JSON.parse(row.payload) : {};
    if (value && typeof value === 'object' && !Array.isArray(value))
      payload = value as Record<string, unknown>;
  } catch {
    payload = {};
  }
  const answers = payload.answers;
  let saved: string[] = [];
  try {
    const list: unknown = row.danger_signs ? JSON.parse(row.danger_signs) : [];
    if (Array.isArray(list)) saved = list.filter((k): k is string => typeof k === 'string');
  } catch {
    saved = [];
  }
  return {
    id: row.id,
    visitId: row.entity_id,
    householdName: row.household_name ?? row.household_fallback ?? null,
    reasonCode: row.reason_code,
    keptAt: row.created_at,
    formId: typeof payload.form_id === 'string' ? payload.form_id : null,
    answers:
      answers && typeof answers === 'object' && !Array.isArray(answers) ? (answers as Answers) : {},
    referral: payload.referral_requested === true,
    visitedAt: typeof payload.visited_at === 'string' ? payload.visited_at : null,
    savedDangerSigns: saved,
  };
}

/** The danger signs in the answers: by the form's own rule, plus those saved on this phone with the visit. */
export function keptDangerSigns(form: ReferenceForm | null, kept: KeptVisit): string[] {
  const found = form ? formDangerSigns(form.fields, kept.answers) : [];
  return [...new Set([...found, ...kept.savedDangerSigns])];
}

/** The day a kept copy is removed automatically. */
export function removalDate(keptAt: string): Date | null {
  const t = Date.parse(keptAt);
  return Number.isNaN(t) ? null : new Date(t + KEPT_DAYS * 24 * 60 * 60 * 1000);
}

/** Visits with danger signs first, then the most recently kept. */
export function sortKept<T extends { keptAt: string; danger: boolean }>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    a.danger !== b.danger ? (a.danger ? -1 : 1) : b.keptAt.localeCompare(a.keptAt),
  );
}

/** The label of each danger sign, from the form; the key itself when the form does not know it. */
export function dangerLabels(
  form: ReferenceForm | null,
  keys: string[],
  language: 'fr' | 'en',
): string[] {
  return keys.map((key) => {
    const f = form?.fields.find((x) => x.key === key);
    return f ? (language === 'en' ? f.label_en : f.label_fr) : key;
  });
}

export interface AnswerLine {
  label: string;
  value: string;
  danger: boolean;
}

function valueOf(
  field: FormField | undefined,
  value: unknown,
  language: 'fr' | 'en',
  words: { yes: string; no: string; notAsked: string },
): string {
  if (value === null || value === undefined || value === '') return words.notAsked;
  if (typeof value === 'boolean') return value ? words.yes : words.no;
  const choice = field?.choices?.find((c) => c.value === value);
  if (choice) return language === 'en' ? choice.label_en : choice.label_fr;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value as string | number);
  return field?.unit ? `${text} ${field.unit}` : text;
}

/**
 * The answers in the form's order with the form's own labels. An answer the form does not know (another version) is
 * still shown, under its key: nothing the CHW recorded is hidden.
 */
export function answerLines(
  form: ReferenceForm | null,
  answers: Answers,
  language: 'fr' | 'en',
  words: { yes: string; no: string; notAsked: string },
  danger: readonly string[] = [],
): AnswerLine[] {
  const fields = form?.fields ?? [];
  const lines: AnswerLine[] = fields.map((f) => ({
    label: language === 'en' ? f.label_en : f.label_fr,
    value: valueOf(f, answers[f.key], language, words),
    danger: danger.includes(f.key),
  }));
  const known = new Set(fields.map((f) => f.key));
  for (const [key, value] of Object.entries(answers)) {
    if (!known.has(key))
      lines.push({
        label: key,
        value: valueOf(undefined, value, language, words),
        danger: danger.includes(key),
      });
  }
  return lines;
}
