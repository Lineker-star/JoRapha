import { z } from 'zod';

import { hasDangerSign } from '../../../../../supabase/functions/ai-gateway/danger';

/** What the ai-gateway Edge Function accepts and answers (supabase/functions/ai-gateway/gateway.ts). */
export const ASSISTANT_TASKS = [
  'navigate',
  'educate',
  'prepare_visit',
  'explain_document',
] as const;
export type AssistantTask = (typeof ASSISTANT_TASKS)[number];

export const ASSISTANT_SYMPTOMS = [
  'breathing',
  'chest_pain',
  'unconscious',
  'convulsions',
  'heavy_bleeding',
  'pregnancy_danger',
  'sick_baby',
  'self_harm',
] as const;

export const askSchema = z
  .object({
    task: z.enum(ASSISTANT_TASKS),
    locale: z.enum(['fr', 'en']),
    question: z.string().trim().max(1000),
    symptoms: z.array(z.enum(ASSISTANT_SYMPTOMS)).max(ASSISTANT_SYMPTOMS.length),
    documentId: z.guid().nullable(),
    patientId: z.guid().nullable(),
  })
  // A danger sign, ticked or typed, is enough: an incomplete form must never hide it.
  .refine(
    (v) =>
      hasDangerSign(v.question, v.symptoms) ||
      (v.task === 'explain_document') === (v.documentId !== null),
  )
  .refine((v) => v.question.length >= 3 || v.symptoms.length > 0 || v.documentId !== null);

export const replySchema = z.object({
  outcome: z.enum(['answer', 'abstain', 'refuse', 'escalate', 'unavailable', 'limited']),
  text: z.string().optional(),
  citations: z
    .array(z.object({ assetId: z.string(), title: z.string(), version: z.number() }))
    .optional(),
  reference: z.string().optional(),
});
export type AssistantReply = z.infer<typeof replySchema>;

export const statusSchema = z.object({ available: z.boolean(), explain_document: z.boolean() });

export const overviewSchema = z.object({
  can_enable: z.boolean(),
  can_approve: z.boolean(),
  flags: z.array(
    z.object({
      key: z.enum(['ai_gateway', 'ai_explain_document']),
      enabled: z.boolean(),
      reason: z.string(),
      clinical_hold: z.boolean(),
      changed_at: z.string(),
    }),
  ),
  policies: z.array(
    z.object({
      version: z.number(),
      model: z.string(),
      status: z.enum(['draft', 'approved', 'retired']),
      system_prompt: z.string(),
      approval_reference: z.string().nullable(),
      approved_on: z.string().nullable(),
    }),
  ),
  last_30_days: z.record(z.string(), z.number()),
});
