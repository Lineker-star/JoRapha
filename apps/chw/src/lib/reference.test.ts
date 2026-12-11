import { describe, expect, it, vi } from 'vitest';

import { formFor, parseReference } from './reference';

vi.mock('./supabase', () => ({ supabase: {} }));

const ref = {
  as_of: '2026-12-11T10:00:00Z',
  forms: [
    {
      id: 'f1',
      code: 'household_screening',
      version: 1,
      title_fr: 'a',
      title_en: 'a',
      fields: [],
      education_fr: null,
      education_en: null,
    },
    {
      id: 'f2',
      code: 'household_screening',
      version: 2,
      title_fr: 'b',
      title_en: 'b',
      fields: [],
      education_fr: null,
      education_en: null,
    },
  ],
  activities: [
    {
      catchment_id: 'c1',
      code: 'household_visit',
      label_fr: 'Visite',
      label_en: 'Visit',
      form_code: 'household_screening',
    },
  ],
  organizations: [],
  my_visits: [],
};

describe('reference data', () => {
  it('reads the cached copy and ignores a damaged one', () => {
    expect(parseReference(JSON.stringify(ref))?.forms).toHaveLength(2);
    expect(parseReference('{broken')).toBeNull();
    expect(parseReference(JSON.stringify({ forms: 'x' }))).toBeNull();
    expect(parseReference(null)).toBeNull();
  });

  it("uses the newest approved version of the activity's form", () => {
    expect(formFor(parseReference(JSON.stringify(ref))!, ref.activities[0]!)?.id).toBe('f2');
  });
});
