import { describe, expect, it } from 'vitest';

import { DANGER_SYMPTOMS } from '../../../../../supabase/functions/ai-gateway/danger';
import { TASKS } from '../../../../../supabase/functions/ai-gateway/gateway';
import { askSchema, ASSISTANT_SYMPTOMS, ASSISTANT_TASKS } from './rules';

describe('assistant form', () => {
  it('offers exactly the tasks and danger signs the gateway knows', () => {
    expect([...ASSISTANT_TASKS]).toEqual([...TASKS]);
    expect([...ASSISTANT_SYMPTOMS]).toEqual([...DANGER_SYMPTOMS]);
  });

  it('accepts a ticked danger sign without a question, and nothing empty', () => {
    const base = {
      task: 'educate',
      locale: 'fr',
      question: '',
      symptoms: [],
      documentId: null,
      patientId: null,
    };
    expect(askSchema.safeParse(base).success).toBe(false);
    expect(askSchema.safeParse({ ...base, symptoms: ['breathing'] }).success).toBe(true);
    expect(askSchema.safeParse({ ...base, task: 'explain_document' }).success).toBe(false);
    expect(
      askSchema.safeParse({ ...base, task: 'explain_document', symptoms: ['chest_pain'] }).success,
    ).toBe(true);
  });
});
