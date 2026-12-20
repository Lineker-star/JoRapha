import { describe, expect, it } from 'vitest';

import {
  answerLines,
  dangerLabels,
  keptDangerSigns,
  parseKeptVisit,
  removalDate,
  sortKept,
} from './keptVisits';
import type { ReferenceForm } from './reference';

const form: ReferenceForm = {
  id: 'form-1',
  code: 'child',
  version: 1,
  title_fr: 'Enfant',
  title_en: 'Child',
  education_fr: null,
  education_en: null,
  fields: [
    { key: 'fever', type: 'boolean', label_fr: 'Fièvre', label_en: 'Fever' },
    { key: 'temp', type: 'number', label_fr: 'Température', label_en: 'Temperature', unit: '°C' },
    {
      key: 'eat',
      type: 'choice',
      label_fr: 'Mange',
      label_en: 'Eats',
      choices: [{ value: 'no', label_fr: 'Non', label_en: 'Not at all' }],
    },
    { key: 'cough', type: 'boolean', label_fr: 'Toux', label_en: 'Cough' },
  ],
};
const words = { yes: 'Yes', no: 'No', notAsked: 'Not asked' };

describe('a refused visit kept on the phone', () => {
  it('reads the answers, the form and the referral from the kept operation', () => {
    const kept = parseKeptVisit({
      id: 'op-1',
      entity_id: 'visit-1',
      payload: JSON.stringify({
        form_id: 'form-1',
        answers: { fever: true },
        referral_requested: true,
        visited_at: '2026-12-19T09:00:00Z',
      }),
      reason_code: 'FORM_NOT_APPROVED',
      created_at: '2026-12-19T10:00:00Z',
      household_name: 'Test Household',
    });
    expect(kept).toMatchObject({
      visitId: 'visit-1',
      formId: 'form-1',
      answers: { fever: true },
      referral: true,
      reasonCode: 'FORM_NOT_APPROVED',
      householdName: 'Test Household',
    });
  });

  it('is still listed when the kept text cannot be read', () => {
    const kept = parseKeptVisit({
      id: 'op-2',
      entity_id: 'visit-2',
      payload: 'not json',
      reason_code: null,
      created_at: '2026-12-19T10:00:00Z',
      household_name: null,
    });
    expect(kept.answers).toEqual({});
    expect(kept.formId).toBeNull();
  });
});

describe('the answers, as the CHW entered them', () => {
  it('uses the form’s labels, order, units and choice names', () => {
    const lines = answerLines(form, { temp: 39.5, fever: true, eat: 'no' }, 'en', words);
    expect(lines).toEqual([
      { label: 'Fever', value: 'Yes', danger: false },
      { label: 'Temperature', value: '39.5 °C', danger: false },
      { label: 'Eats', value: 'Not at all', danger: false },
      { label: 'Cough', value: 'Not asked', danger: false },
    ]);
  });

  it('never hides an answer the form does not know, nor answers without a form', () => {
    expect(answerLines(form, { extra: 'x' }, 'fr', words).at(-1)).toEqual({
      label: 'extra',
      value: 'x',
      danger: false,
    });
    expect(answerLines(null, { fever: false }, 'fr', words)).toEqual([
      { label: 'fever', value: 'No', danger: false },
    ]);
  });
});

describe('danger signs on a kept visit', () => {
  const dangerForm: ReferenceForm = {
    ...form,
    fields: form.fields.map((f) =>
      f.key === 'temp'
        ? { ...f, danger: { gte: 39 } }
        : f.key === 'fever'
          ? { ...f, danger: { equals: true } }
          : f,
    ),
  };
  const row = {
    id: 'op-2',
    entity_id: 'visit-2',
    payload: JSON.stringify({
      form_id: 'form-1',
      answers: { fever: false, temp: 39.5 },
      household_id: 'h-1',
    }),
    reason_code: null,
    created_at: '2026-12-01T10:00:00Z',
    household_name: null,
    household_fallback: 'Household One – Bertoua',
    danger_signs: '["eat"]',
  };

  it('finds them by the form rule and adds those saved on the phone, with labels and marked lines', () => {
    const kept = parseKeptVisit(row);
    expect(kept.householdName).toBe('Household One – Bertoua');
    const signs = keptDangerSigns(dangerForm, kept);
    expect(signs.sort()).toEqual(['eat', 'temp']);
    expect(dangerLabels(dangerForm, ['temp', 'unknown'], 'en')).toEqual(['Temperature', 'unknown']);
    const lines = answerLines(dangerForm, kept.answers, 'en', words, signs);
    expect(lines.find((l) => l.label === 'Temperature')).toMatchObject({
      danger: true,
      value: '39.5 °C',
    });
    expect(lines.find((l) => l.label === 'Fever')?.danger).toBe(false);
  });

  it('still shows saved danger signs when the form is not known and tolerates a bad saved list', () => {
    expect(keptDangerSigns(null, parseKeptVisit(row))).toEqual(['eat']);
    expect(parseKeptVisit({ ...row, danger_signs: 'not json' }).savedDangerSigns).toEqual([]);
  });

  it('puts danger visits first, then the most recent, and dates the automatic removal', () => {
    const sorted = sortKept([
      { keptAt: '2026-12-03T00:00:00Z', danger: false, n: 1 },
      { keptAt: '2026-12-01T00:00:00Z', danger: true, n: 2 },
      { keptAt: '2026-12-02T00:00:00Z', danger: true, n: 3 },
    ]);
    expect(sorted.map((s) => s.n)).toEqual([3, 2, 1]);
    expect(removalDate('2026-12-01T10:00:00Z')?.toISOString()).toBe('2026-12-31T10:00:00.000Z');
    expect(removalDate('bad')).toBeNull();
  });
});
