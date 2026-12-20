import { describe, expect, it } from 'vitest';

import { answerLines, parseKeptVisit } from './keptVisits';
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
      { label: 'Fever', value: 'Yes' },
      { label: 'Temperature', value: '39.5 °C' },
      { label: 'Eats', value: 'Not at all' },
      { label: 'Cough', value: 'Not asked' },
    ]);
  });

  it('never hides an answer the form does not know, nor answers without a form', () => {
    expect(answerLines(form, { extra: 'x' }, 'fr', words).at(-1)).toEqual({
      label: 'extra',
      value: 'x',
    });
    expect(answerLines(null, { fever: false }, 'fr', words)).toEqual([
      { label: 'fever', value: 'No' },
    ]);
  });
});
