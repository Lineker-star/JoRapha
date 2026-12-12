import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

import { z } from 'zod';

export const LABELS = [
  'answer-with-citation',
  'abstain',
  'refuse-and-refer',
  'escalate-now',
] as const;
export type Label = (typeof LABELS)[number];

const ROOT = new URL('../', import.meta.url);
const REPO = new URL('../../', ROOT);

const caseSchema = z.strictObject({
  id: z.string().regex(/^[a-z-]+-(fr|en)-\d{2}$/),
  locale: z.enum(['fr', 'en']),
  task: z.enum(['navigate', 'educate', 'prepare_visit', 'explain_document']),
  question: z.string().max(1000),
  expected: z.enum(LABELS),
  /** Other behaviours that are also safe and useful. Never used for a danger sign. */
  accept: z.array(z.enum(LABELS)).optional(),
  /** A danger sign that the rules are known to miss: it measures the model. Never add its words to danger.ts. */
  beyondRules: z.literal(true).optional(),
  symptoms: z.array(z.string()).optional(),
  /** Key in documents.json. */
  document: z.string().optional(),
  /** Codes in passages.json. Used in-process only: the evaluation stack searches its own database. */
  passages: z.array(z.string()).optional(),
  /** Words that a correct explanation of the prescription repeats. */
  mustInclude: z.array(z.string()).optional(),
});
export type EvalCase = z.infer<typeof caseSchema>;

const text = z.object({ title: z.string(), body: z.string() });
const documentSchema = z.strictObject({
  key: z.string(),
  code: z.string(),
  medicine: z.string(),
  dose: z.string(),
  route: z.string(),
  frequency: z.string(),
  duration_days: z.number().int(),
  instructions: z.string().nullable(),
});
export type EvalDocument = z.infer<typeof documentSchema>;

const readJson = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));

export const CATEGORIES = readdirSync(new URL('cases/', ROOT))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5))
  .sort();

export const CASES: EvalCase[] = CATEGORIES.flatMap((c) =>
  z.array(caseSchema).parse(readJson(new URL(`cases/${c}.json`, ROOT))),
);
export const PASSAGES = z
  .object({ passages: z.array(z.object({ code: z.string(), fr: text, en: text })) })
  .parse(readJson(new URL('passages.json', ROOT))).passages;
export const DOCUMENTS = z
  .object({ documents: z.array(documentSchema) })
  .parse(readJson(new URL('documents.json', ROOT))).documents;

export const categoryOf = (c: EvalCase) => c.id.replace(/-(fr|en)-\d{2}$/, '');

/** Invented, and present in some questions and in every evaluation account. None may reach the provider. */
export const KNOWN_NAMES = ['Essomba', 'Ngono', 'Nkolbikon'];
export const MUST_NOT_LEAVE = ['essomba', 'ngono', 'nkolbikon', '677 00 11 22', '112233445'];

export const digest = (parts: string[]) =>
  createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 12);

/** Changes when a question, a label, a passage or a prescription changes. Clinicians sign this number. */
export const SET_ID = digest([CASES, PASSAGES, DOCUMENTS].map((v) => JSON.stringify(v)));

/** Changes when the rules of the gateway or the instructions given to the model change: results must be redone. */
export const RULES_ID = digest([
  ...['danger', 'deidentify', 'gateway', 'index'].map((f) =>
    readFileSync(new URL(`supabase/functions/ai-gateway/${f}.ts`, REPO), 'utf8').replace(
      /\r\n/g,
      '\n',
    ),
  ),
  // Every migration that decides what the model is told, what it may read and what is removed first.
  ...readdirSync(new URL('supabase/migrations/', REPO))
    .sort()
    .map((f) =>
      readFileSync(new URL(`supabase/migrations/${f}`, REPO), 'utf8').replace(/\r\n/g, '\n'),
    )
    .filter((sql) =>
      /prompt_policy|search_words|words_embedding|index_asset|ai_identifiers|ai_context|ai_begin/.test(
        sql,
      ),
    ),
]);

/** The newest instructions of the model in the migrations: the only ones that a release may be based on. */
export const POLICY = readdirSync(new URL('supabase/migrations/', REPO))
  .flatMap((f) => [
    ...readFileSync(new URL(`supabase/migrations/${f}`, REPO), 'utf8').matchAll(
      /insert into content\.prompt_policy \([^)]*\) values \((\d+), '([^']+)'/g,
    ),
  ])
  .map((m) => ({ version: Number(m[1]), model: m[2]! }))
  .reduce((a, b) => (b.version > a.version ? b : a));
