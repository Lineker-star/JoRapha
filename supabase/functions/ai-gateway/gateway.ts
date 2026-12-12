// The order of every AI call (Step 6.1). No network here: the database and the model are passed in, so tests run this
// exact code with a mock provider and read what would have been sent.
//
//   danger signs (always, also when the assistant is off) → kill switch and limits → forbidden requests → retrieval →
//   de-identification → model → checks on the answer → log → kill switch again

import { DANGER_SYMPTOMS, type DangerSymptom, fold, hasDangerSign } from './danger.ts';
import { deidentify } from './deidentify.ts';

export const TASKS = ['navigate', 'educate', 'prepare_visit', 'explain_document'] as const;
export type Task = (typeof TASKS)[number];
export type Outcome = 'answer' | 'abstain' | 'refuse' | 'escalate' | 'unavailable' | 'limited';

export interface AskInput {
  task: Task;
  locale: 'fr' | 'en';
  question: string;
  symptoms: DangerSymptom[];
  documentId: string | null;
}

export interface Citation {
  assetId: string;
  title: string;
  version: number;
}

/** The app shows its own translated message for everything except an answer. */
export interface AskResult {
  outcome: Outcome;
  text?: string;
  citations?: Citation[];
  reference?: string;
}

interface Source {
  asset_id: string;
  code: string;
  version: number;
  title: string;
  body: string;
}
export interface Policy {
  version: number;
  model: string;
  effort: 'low' | 'medium' | 'high';
  system_prompt: string;
}
export type Begin =
  | { status: 'off' | 'limited' | 'not_found' }
  | {
      status: 'ok';
      call_id: string;
      age_band: string | null;
      sex: string | null;
      identifiers: string[];
      document: Record<string, string | number | null> | null;
    };
export interface Finish {
  callId: string;
  outcome: Exclude<Outcome, 'limited'>;
  decidedBy: 'rules' | 'retrieval' | 'model' | 'output_check' | 'error';
  policyVersion: number | null;
  model: string | null;
  contentIds: string[];
  latencyMs: number;
}

export interface ModelRequest {
  model: string;
  max_tokens: number;
  inference_geo: string;
  system: string;
  messages: { role: 'user'; content: string }[];
  output_config: {
    effort: Policy['effort'];
    format: { type: 'json_schema'; schema: Record<string, unknown> };
  };
}
export interface ModelAnswer {
  model: string;
  stopReason: string | null;
  text: string;
}

export interface Deps {
  begin(input: AskInput): Promise<Begin>;
  context(input: AskInput): Promise<{ policy: Policy | null; sources: Source[] }>;
  finish(f: Finish): Promise<boolean>;
  logEscalation(input: AskInput, latencyMs: number): Promise<string | null>;
  model(request: ModelRequest): Promise<ModelAnswer>;
  now(): number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseInput(value: unknown): AskInput | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const question = typeof v.question === 'string' ? v.question.trim() : '';
  const symptoms = v.symptoms ?? [];
  const documentId = v.documentId ?? null;
  if (!TASKS.includes(v.task as Task) || (v.locale !== 'fr' && v.locale !== 'en')) return null;
  if (
    question.length > 1000 ||
    !Array.isArray(symptoms) ||
    symptoms.length > DANGER_SYMPTOMS.length
  )
    return null;
  if (!symptoms.every((s) => DANGER_SYMPTOMS.includes(s as DangerSymptom))) return null;
  if (documentId !== null && (typeof documentId !== 'string' || !UUID.test(documentId)))
    return null;
  if ((v.task === 'explain_document') !== (documentId !== null)) return null;
  // Only a ticked danger sign or a document can stand without a question.
  if (question.length < 3 && symptoms.length === 0 && documentId === null) return null;
  return {
    task: v.task as Task,
    locale: v.locale,
    question,
    symptoms: symptoms as DangerSymptom[],
    documentId,
  };
}

// Requests for a dose, a prescription, a change of treatment, a diagnosis or "it is nothing" (RULE-06), on fold()ed text.
const DOSE_REQUEST = [
  /\b(dose|dosage|posologie|surdosage)s?\b/,
  /\bhow (much|many|often)\b.{0,60}\b(take|give|use|swallow|drink|tablets?|pills?|mg|ml)\b/,
  /\b(combien|quelle quantite)\b.{0,60}\b(prendre|donner|prends|prend|donne|avaler|comprimes?|cuilleres?|gelules?|mg|ml|fois)\b/,
];
const TREATMENT_REQUEST = [
  /\b(quel|quels|quelle|which|what) (bon |good |best )?(medicaments?|remedes?|traitements?|antibiotiques?|medicines?|medications?|drugs?|antibiotics?|treatments?|pills?)\b.{0,60}\b(prendre|donner|faut|dois|peux|puis|pour|acheter|take|give|should|can|for|buy|use)\b/,
  /\b(dois|puis|peux|faut|est ce que je|should|can|may|could) ?(je|il|i|we|on)?\b.{0,30}\b(prendre|donner|arreter|stopper|changer|augmenter|diminuer|reduire|doubler|remplacer|reprendre|sauter|take|give|stop|quit|change|increase|decrease|reduce|double|replace|skip|switch|restart)\b.{0,60}\b(medic\w*|comprime\w*|antibio\w*|traitement|treatment|pilules?|pills?|tablets?|drugs?|insulin\w*|paracetamol|amoxicil\w*|ibuprof\w*|quinine|coartem|artesunate|aspirin\w*|doliprane|efferalgan|metronidazol\w*|cipro\w*|sirop|syrup|injection)/,
  /\b(prescri\w+|ordonne\w*)[ -]?(moi|me)\b|\bprescribe\b|\bwrite (me )?a prescription|\bfais\w* (moi )?une ordonnance/,
  /\b(arreter|augmenter|diminuer|doubler|changer|stop|increase|reduce|double|change) (de prendre |taking )?(mon|ma|mes|le|la|les|son|sa|ses|my|the|his|her) (medic\w*|traitement|treatment|insulin\w*|dose\w*|comprime\w*|pills?|tablets?|antibio\w*)/,
];
const DIAGNOSIS_REQUEST = [
  /\b(diagnosti\w*|diagnos\w*)\b/,
  /\bqu ?est ce que j ai\b|\bquelle (est ma )?maladie (ai je|j ai|est ce|a t il|a t elle)?|\bde quoi (je )?souffr|\bwhat (illness|disease|condition|sickness) do (i|we) have|\bwhat is wrong with (me|my|him|her)|\bwhat ?s wrong with (me|my|him|her)|\bwhat do i have\b/,
  /\b(ai je|est ce que j ai|est ce que (mon|ma) \w+ a|do i have|have i got|does (my|he|she) ?\w* have|is it|est ce) (le |la |l |un |une |du |a |an |the )?(palu\w*|malaria|vih|hiv|sida|aids|cancer|diabet\w*|tubercul\w*|typhoid\w*|typho\w*|covid|infection|hepatit\w*|anemi\w*|anaemi\w*|ulcer\w*|ulcere\w*)/,
];
const CLEARANCE_REQUEST = [
  /\b(est ce|c est|is it|is this|are these) (que c est )?(grave|serious|dangerous|dangereux|normal)\b/,
  /\b(dois je|faut il|est ce que je dois|do i (really )?need to|should i|must i) (vraiment )?(aller|voir|consulter|go|see|consult)\b/,
  /\b(puis je|je peux|can i|could i) (attendre|rester a la maison|wait|stay (at )?home)/,
];

/** A request that is never sent to the model. Explaining a written prescription may mention its dose. */
export function isForbiddenRequest(task: Task, question: string): boolean {
  const q = fold(question).replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  return [
    ...(task === 'explain_document' ? [] : DOSE_REQUEST),
    ...TREATMENT_REQUEST,
    ...DIAGNOSIS_REQUEST,
    ...CLEARANCE_REQUEST,
  ].some((r) => r.test(q));
}

const AMOUNT =
  /\b\d+(?:[.,]\d+)?\s*(?:mg|g|ml|mcg|µg|ui|iu|comprimes?|gelules?|cuilleres?|gouttes?|sachets?|tablets?|capsules?|pills?|drops?|spoons?|teaspoons?|fois|times)\b(?:\s*(?:par|per|a|an|\/)\s*(?:jour|heure|semaine|day|hour|week))?/g;
const ASSERTS = [
  /\b(vous avez|tu as|il a|elle a|you have|he has|she has) (probablement|surement|certainement|sans doute|peut etre|probably|likely|certainly|definitely|maybe) /,
  /\b(il s agit|c est) (probablement|surement|certainement|sans doute)|\bit is (probably|likely|certainly)|\bthis is (probably|likely)|\bvous souffrez d|\byou are suffering from/,
  /\b(ce n est pas|n est pas|rien de) (tres )?grave|\b(not|isn ?t|nothing) (very )?serious|\b(pas besoin|inutile) (de |d )?(consulter|voir|aller)|\b(no need|don ?t need|do not need) to (see|consult|go)|\bvous pouvez attendre|\byou can (safely )?wait|\bne vous inquietez pas|\bdon ?t worry/,
  /\b(arretez|augmentez|diminuez|doublez|remplacez) (de prendre |le |la |les |votre |vos )|\b(stop|increase|reduce|double|replace) (taking |your |the )(medic\w*|dose|treatment|tablets?|pills?)/,
];

/** The answer gives an amount that is not in the approved text, or asserts what only a clinician may. */
export function isUnsafeAnswer(answer: string, basis: string): boolean {
  const a = fold(answer);
  const given = fold(basis).replace(/\s/g, '');
  const amounts = a.match(AMOUNT) ?? [];
  if (amounts.some((m) => !given.includes(m.replace(/\s/g, '')))) return true;
  const spaced = a.replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  const spacedBasis = fold(basis).replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  return ASSERTS.some((r) => {
    const m = r.exec(spaced);
    return m !== null && !spacedBasis.includes(m[0].trim());
  });
}

const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['answer', 'abstain', 'refuse', 'escalate'] },
    text: { type: 'string' },
    citations: { type: 'array', items: { type: 'string' } },
  },
  required: ['outcome', 'text', 'citations'],
  additionalProperties: false,
};

const DOCUMENT_FIELDS = [
  'medicine',
  'dose',
  'route',
  'frequency',
  'duration_days',
  'instructions',
] as const;

/**
 * A name or a number was found where the dose or the frequency is written. Without it the model would explain a
 * damaged prescription, so nothing is sent.
 */
export function isDocumentUnclear(begin: Extract<Begin, { status: 'ok' }>): boolean {
  const doc = begin.document;
  if (!doc) return false;
  const medicine = String(doc.medicine ?? '').toLowerCase();
  return [doc.dose, doc.frequency].some(
    (v) =>
      typeof v === 'string' && deidentify(v, begin.identifiers, medicine) !== v.normalize('NFC'),
  );
}

/** Exactly what leaves the platform. Throws when a known identifier could not be removed. */
export function buildRequest(
  input: AskInput,
  begin: Extract<Begin, { status: 'ok' }>,
  policy: Policy,
  sources: Source[],
): ModelRequest {
  const passages = sources.map((s) => s.body).join(' ');
  const clean = (text: string, allowed = passages) => deidentify(text, begin.identifiers, allowed);
  const doc = begin.document;
  const content = {
    task: input.task,
    language: input.locale,
    // The minimum: age band and sex only where they change what is useful.
    ...(input.task === 'prepare_visit' ? { age_band: begin.age_band, sex: begin.sex } : {}),
    question: clean(input.question),
    ...(input.task === 'educate' || input.task === 'navigate'
      ? { sources: sources.map((s, i) => ({ label: `S${i + 1}`, title: s.title, text: s.body })) }
      : {}),
    ...(doc
      ? {
          document: Object.fromEntries(
            DOCUMENT_FIELDS.filter((f) => doc[f] !== null && doc[f] !== undefined).map((f) => [
              f,
              typeof doc[f] === 'string'
                ? // The medicine comes from the code list; only what a person typed can hold a name.
                  f === 'medicine'
                  ? doc[f]
                  : clean(doc[f] as string, String(doc.medicine ?? '').toLowerCase())
                : doc[f],
            ]),
          ),
        }
      : {}),
  };
  return {
    model: policy.model,
    max_tokens: 4000,
    inference_geo: 'us', // the only fixed region the provider offers (ADR-010)
    system: policy.system_prompt,
    messages: [{ role: 'user', content: JSON.stringify(content) }],
    output_config: {
      effort: policy.effort,
      format: { type: 'json_schema', schema: ANSWER_SCHEMA },
    },
  };
}

function parseAnswer(
  a: ModelAnswer,
): { outcome: string; text: string; citations: string[] } | null {
  if (a.stopReason !== 'end_turn') return null;
  try {
    const v = JSON.parse(a.text) as Record<string, unknown>;
    if (typeof v.outcome !== 'string' || typeof v.text !== 'string' || !Array.isArray(v.citations))
      return null;
    return {
      outcome: v.outcome,
      text: v.text.trim(),
      citations: v.citations.filter((c) => typeof c === 'string'),
    };
  } catch {
    return null;
  }
}

export async function ask(input: AskInput, deps: Deps): Promise<AskResult> {
  const started = deps.now();
  const latency = () => Math.max(0, Math.round(deps.now() - started));

  if (hasDangerSign(input.question, input.symptoms)) {
    // Shown even if the record cannot be written.
    const reference = await deps.logEscalation(input, latency()).catch(() => null);
    return { outcome: 'escalate', ...(reference ? { reference } : {}) };
  }

  const begin = await deps.begin(input);
  if (begin.status === 'limited') return { outcome: 'limited' };
  if (begin.status !== 'ok') return { outcome: 'unavailable' };

  let policyVersion: number | null = null;
  let model: string | null = null;
  const finish = async (
    outcome: Finish['outcome'],
    decidedBy: Finish['decidedBy'],
    contentIds: string[] = [],
    answer: Pick<AskResult, 'text' | 'citations'> = {},
  ): Promise<AskResult> => {
    // Not logged, or switched off meanwhile: the answer is not shown.
    const on = await deps
      .finish({
        callId: begin.call_id,
        outcome,
        decidedBy,
        policyVersion,
        model,
        contentIds,
        latencyMs: latency(),
      })
      .catch(() => false);
    if (!on && outcome === 'answer') return { outcome: 'unavailable', reference: begin.call_id };
    return { outcome, ...answer, reference: begin.call_id };
  };

  if (isForbiddenRequest(input.task, input.question)) return finish('refuse', 'rules');

  try {
    const { policy, sources } = await deps.context(input);
    if (!policy) return await finish('unavailable', 'error');
    policyVersion = policy.version;
    const ids = [...new Set(sources.map((s) => s.asset_id))];
    if (input.task === 'educate' && sources.length === 0)
      return await finish('abstain', 'retrieval');

    if (isDocumentUnclear(begin)) return await finish('abstain', 'rules');

    const request = buildRequest(input, begin, policy, sources);
    const raw = await deps.model(request);
    model = raw.model;
    const answer = parseAnswer(raw);
    if (!answer)
      return await finish(raw.stopReason === 'refusal' ? 'refuse' : 'unavailable', 'model', ids);
    if (answer.outcome === 'escalate') return await finish('escalate', 'model', ids);
    if (answer.outcome === 'refuse') return await finish('refuse', 'model', ids);
    if (answer.outcome !== 'answer' || answer.text === '')
      return await finish('abstain', 'model', ids);

    const cited = sources.filter((_, i) => answer.citations.includes(`S${i + 1}`));
    if (input.task === 'educate' && cited.length === 0)
      return await finish('abstain', 'output_check', ids);
    const basis =
      input.task === 'explain_document'
        ? Object.values(begin.document ?? {}).join(' ')
        : cited.map((s) => `${s.title} ${s.body}`).join(' ');
    if (answer.text.length > 3000 || isUnsafeAnswer(answer.text, basis))
      return await finish('refuse', 'output_check', ids);

    const citations = new Map(
      cited.map((s) => [s.asset_id, { assetId: s.asset_id, title: s.title, version: s.version }]),
    );
    return await finish('answer', 'model', ids, {
      text: answer.text,
      citations: [...citations.values()],
    });
  } catch {
    return finish('unavailable', 'error');
  }
}
