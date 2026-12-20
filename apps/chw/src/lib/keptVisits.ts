import type { Answers, FormField } from '@jorapha/domain';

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
}

export interface KeptVisitRow {
  id: string;
  entity_id: string;
  payload: string | null;
  reason_code: string | null;
  created_at: string;
  household_name: string | null;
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
  return {
    id: row.id,
    visitId: row.entity_id,
    householdName: row.household_name,
    reasonCode: row.reason_code,
    keptAt: row.created_at,
    formId: typeof payload.form_id === 'string' ? payload.form_id : null,
    answers:
      answers && typeof answers === 'object' && !Array.isArray(answers) ? (answers as Answers) : {},
    referral: payload.referral_requested === true,
    visitedAt: typeof payload.visited_at === 'string' ? payload.visited_at : null,
  };
}

export interface AnswerLine {
  label: string;
  value: string;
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
): AnswerLine[] {
  const fields = form?.fields ?? [];
  const lines: AnswerLine[] = fields.map((f) => ({
    label: language === 'en' ? f.label_en : f.label_fr,
    value: valueOf(f, answers[f.key], language, words),
  }));
  const known = new Set(fields.map((f) => f.key));
  for (const [key, value] of Object.entries(answers)) {
    if (!known.has(key))
      lines.push({ label: key, value: valueOf(undefined, value, language, words) });
  }
  return lines;
}
