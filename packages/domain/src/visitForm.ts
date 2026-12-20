/**
 * Visit forms (Step 4.3, migration 0034). The same rules as private.form_answers_problem and private.form_danger_signs
 * on the server, so the CHW app can warn about danger signs BEFORE the visit is synced. The server stays the
 * authority: it recomputes the danger signs and never takes them from the phone.
 */

export interface FormChoice {
  value: string;
  label_fr: string;
  label_en: string;
}

export interface FormField {
  key: string;
  type: 'number' | 'boolean' | 'choice' | 'text';
  label_fr: string;
  label_en: string;
  required?: boolean;
  min?: number;
  max?: number;
  unit?: string;
  choices?: FormChoice[];
  danger?: { equals?: unknown; lte?: number; gte?: number };
}

export type Answers = Record<string, unknown>;

/** Null when the answers fit the form, else 'ANSWERS_INVALID' (same rule as the server). */
export function formAnswersProblem(
  fields: readonly FormField[],
  answers: Answers,
): 'ANSWERS_INVALID' | null {
  const keys = new Set(fields.map((f) => f.key));
  if (Object.keys(answers).some((k) => !keys.has(k))) return 'ANSWERS_INVALID';
  for (const field of fields) {
    const value = answers[field.key];
    if (value === undefined || value === null) {
      if (field.required) return 'ANSWERS_INVALID';
      continue;
    }
    switch (field.type) {
      case 'boolean':
        if (typeof value !== 'boolean') return 'ANSWERS_INVALID';
        break;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) return 'ANSWERS_INVALID';
        if (field.min !== undefined && value < field.min) return 'ANSWERS_INVALID';
        if (field.max !== undefined && value > field.max) return 'ANSWERS_INVALID';
        break;
      case 'choice':
        if (typeof value !== 'string' || !(field.choices ?? []).some((c) => c.value === value)) {
          return 'ANSWERS_INVALID';
        }
        break;
      case 'text':
        if (typeof value !== 'string' || value.length > 500) return 'ANSWERS_INVALID';
        break;
      default:
        return 'ANSWERS_INVALID';
    }
  }
  return null;
}

/** The danger signs present in the answers, sorted by key (same rule as the server). */
/** The fields whose answer does not fit the form, so the CHW is told which ones. */
export function fieldsWithProblems(fields: readonly FormField[], answers: Answers): string[] {
  return fields
    .filter((f) =>
      formAnswersProblem([f], answers[f.key] === undefined ? {} : { [f.key]: answers[f.key] }),
    )
    .map((f) => f.key);
}

export function formDangerSigns(fields: readonly FormField[], answers: Answers): string[] {
  return fields
    .filter((f) => {
      const value = answers[f.key];
      if (!f.danger || value === undefined || value === null) return false;
      if ('equals' in f.danger && value === f.danger.equals) return true;
      if (typeof value === 'number' && typeof f.danger.lte === 'number' && value <= f.danger.lte)
        return true;
      if (typeof value === 'number' && typeof f.danger.gte === 'number' && value >= f.danger.gte)
        return true;
      return false;
    })
    .map((f) => f.key)
    .sort();
}

/** Turns what was typed into an answer of the field's type; empty input means "not answered". */
export function parseAnswer(field: FormField, input: string | boolean | null): unknown {
  if (input === null || input === '') return undefined;
  if (field.type === 'boolean') return typeof input === 'boolean' ? input : undefined;
  if (field.type === 'number') {
    const n = Number(String(input).replace(',', '.'));
    return Number.isFinite(n) ? n : Number.NaN;
  }
  return String(input).trim() || undefined;
}
