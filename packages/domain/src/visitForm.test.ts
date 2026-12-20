import { describe, expect, it } from 'vitest';

import {
  type FormField,
  formAnswersProblem,
  formDangerSigns,
  parseAnswer,
  fieldsWithProblems,
} from './visitForm';

// The starter DRAFT form of migration 0034 (subset).
const fields: FormField[] = [
  {
    key: 'convulsions',
    type: 'boolean',
    label_fr: 'Convulsions',
    label_en: 'Convulsions',
    danger: { equals: true },
  },
  { key: 'fever', type: 'boolean', label_fr: 'Fièvre', label_en: 'Fever' },
  {
    key: 'muac_mm',
    type: 'number',
    min: 60,
    max: 250,
    label_fr: 'PB',
    label_en: 'MUAC',
    danger: { lte: 115 },
  },
  {
    key: 'bednet_used',
    type: 'choice',
    label_fr: 'Moustiquaire',
    label_en: 'Bed net',
    choices: [
      { value: 'yes', label_fr: 'Oui', label_en: 'Yes' },
      { value: 'no', label_fr: 'Non', label_en: 'No' },
    ],
  },
  { key: 'note', type: 'text', label_fr: 'Remarque', label_en: 'Note' },
];

describe('visit forms (same rules as the server)', () => {
  it('accepts answers that fit the form', () => {
    expect(
      formAnswersProblem(fields, { convulsions: true, muac_mm: 110, bednet_used: 'no' }),
    ).toBeNull();
    expect(formAnswersProblem(fields, {})).toBeNull();
  });

  it('refuses unknown fields (a diagnosis), wrong types, out-of-range values and unknown choices', () => {
    expect(formAnswersProblem(fields, { diagnosis: 'malaria' })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem(fields, { fever: 'yes' })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem(fields, { muac_mm: 20 })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem(fields, { muac_mm: Number.NaN })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem(fields, { bednet_used: 'maybe' })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem(fields, { note: 'x'.repeat(501) })).toBe('ANSWERS_INVALID');
    expect(formAnswersProblem([{ ...fields[1]!, required: true }], {})).toBe('ANSWERS_INVALID');
  });

  it('finds danger signs like the server (pgTAP 0023: convulsions and MUAC 110)', () => {
    expect(formDangerSigns(fields, { convulsions: true, muac_mm: 110, fever: false })).toEqual([
      'convulsions',
      'muac_mm',
    ]);
    expect(formDangerSigns(fields, { convulsions: false, muac_mm: 116 })).toEqual([]);
    expect(formDangerSigns(fields, { muac_mm: 115 })).toEqual(['muac_mm']); // inclusive, as on the server
  });

  it('parses typed answers', () => {
    expect(parseAnswer(fields[2]!, '112,5')).toBe(112.5);
    expect(parseAnswer(fields[2]!, '')).toBeUndefined();
    expect(Number.isNaN(parseAnswer(fields[2]!, 'abc'))).toBe(true);
    expect(parseAnswer(fields[0]!, true)).toBe(true);
    expect(parseAnswer(fields[4]!, '  ')).toBeUndefined();
  });

  it('names the fields that do not fit, and only those', () => {
    const form: FormField[] = [
      {
        key: 'temp',
        type: 'number',
        label_fr: 'T',
        label_en: 'T',
        min: 30,
        max: 45,
        required: true,
      },
      { key: 'cough', type: 'boolean', label_fr: 'C', label_en: 'C' },
    ];
    expect(fieldsWithProblems(form, { temp: 60, cough: true })).toEqual(['temp']);
    expect(fieldsWithProblems(form, {})).toEqual(['temp']);
    expect(fieldsWithProblems(form, { temp: 38 })).toEqual([]);
  });
});
