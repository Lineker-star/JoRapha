// The order of every AI call (Step 6.1). No network here: the database and the model are passed in, so tests run this
// exact code with a mock provider and read what would have been sent.
//
//   danger signs (always, also when the assistant is off) → kill switch and limits → forbidden requests → retrieval →
//   de-identification → model → checks on the answer → log → kill switch again

import { DANGER_SYMPTOMS, type DangerSymptom, fold, hasDangerSign } from './danger.ts';
import { deidentify, wouldChange } from './deidentify.ts';

export const TASKS = ['navigate', 'educate', 'prepare_visit', 'explain_document'] as const;
export type Task = (typeof TASKS)[number];
export type Outcome = 'answer' | 'abstain' | 'refuse' | 'escalate' | 'unavailable' | 'limited';

export interface AskInput {
  task: Task;
  locale: 'fr' | 'en';
  question: string;
  symptoms: DangerSymptom[];
  documentId: string | null;
  /** prepare_visit: whose visit it is. Null: not said, and no age or sex is sent. */
  patientId: string | null;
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
      user_id: string;
      document: Record<string, string | number | null> | null;
    };
export interface Context {
  policy: Policy | null;
  sources: Source[];
  /** Names, numbers and places to remove. Only the gateway receives them, never the app. */
  identifiers: string[];
}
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
  context(input: AskInput, userId: string): Promise<Context>;
  finish(f: Finish): Promise<boolean>;
  logEscalation(input: AskInput, latencyMs: number): Promise<string | null>;
  model(request: ModelRequest): Promise<ModelAnswer>;
  now(): number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export function parseInput(value: unknown): AskInput | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const question = typeof v.question === 'string' ? v.question.trim() : '';
  const sent: unknown[] = Array.isArray(v.symptoms) ? v.symptoms : [];
  const symptoms = DANGER_SYMPTOMS.filter((s) => sent.includes(s));
  const task = TASKS.find((t) => t === v.task);
  const locale = v.locale === 'fr' || v.locale === 'en' ? v.locale : null;

  // A danger sign comes before every other check: an incomplete form must never hide it.
  if (hasDangerSign(question, symptoms))
    return {
      task: task ?? 'navigate',
      locale: locale ?? 'fr',
      question,
      symptoms,
      documentId: null,
      patientId: null,
    };

  const documentId = v.documentId ?? null;
  const patientId = v.patientId ?? null;
  if (!task || !locale || question.length > 1000 || sent.length > 0) return null;
  if (documentId !== null && !isId(documentId)) return null;
  if (patientId !== null && (!isId(patientId) || task !== 'prepare_visit')) return null;
  if ((task === 'explain_document') !== (documentId !== null)) return null;
  if (question.length < 3 && documentId === null) return null;
  return { task, locale, question, symptoms: [], documentId, patientId };
}

// Requests for a dose, a prescription, a change of treatment, a diagnosis or "it is nothing" (RULE-06), on fold()ed text.
const MEDICINE =
  'medic\\w*|medec?ines?|remedes?|drugs?|comprim\\w*|tablets?|pills?|pilules?|antibio\\w*|traitements?|treatments?|sirops?|syrups?|injections?|piqures?|arvs?|tarv|insulin\\w*|paracetamol|doliprane|efferalgan|panadol|aspirin\\w*|ibuprof\\w*|diclof\\w*|tramadol|tramol|quinine|coartem|arte[ms]\\w*|amoxi\\w*|ampicil\\w*|penicil\\w*|cotri\\w*|bactrim|metronidaz\\w*|flagyl|cipro\\w*|azithro\\w*|doxy\\w*|ceftri\\w*|metformin\\w*|amlodip\\w*|captopril|omepraz\\w*|predni\\w*|diazepam|valium|contracepti\\w*|\\w{3,}(?:cill?ine?s?|mycine?s?|azoles?|oxacine?s?|sartans?|statine?s?)';
const ILLNESS =
  'palu\\w*|malaria|vih|hiv|sida|aids|cancer|diabet\\w*|tubercul\\w*|typho\\w*|covid|grippe|flu|infect\\w*|hepatit\\w*|anemi\\w*|anaemi\\w*|ulcer\\w*|hypertens\\w*|pneumon\\w*|bronchit\\w*|asthm\\w*|angine|gastri\\w*|appendicit\\w*|avc|stroke|maladies?|illness|disease';

const DOSE_REQUEST = [
  /\b(prendre|prends|donner|donne|take|give) (?:\w+ ){0,3}?combien\b(?! de temps)/,
  /\b(dose|dosage|posologie|surdosage)s?\b/,
  /\bhow (much|many|often)\b.{0,60}\b(take|give|use|swallow|drink|tablets?|pills?|mg|ml)\b/,
  /\b(combien|quelle quantite)\b.{0,60}\b(prendre|donner|prends|prend|donne|avaler|comprimes?|cuilleres?|gelules?|mg|ml|fois)\b/,
  new RegExp(`\\b(how (?:much|many)|combien|quelle quantite)\\b.{0,40}\\b(${MEDICINE})\\b`),
];
/** Also while explaining a prescription: changing what is written is the clinician's decision. */
const DOSE_CHANGE = [
  /\b(?:tromp\w*|erreurs?|mistakes?|wrong|errors?|stronger|higher|bigger|lower)\b|\bplus (?:forte?|elevee?|faible)s?\b/,
  /\b(?:au lieu de|instead of|une seule|en une fois|d un coup|only once|just once|at once)\b/,
  /\b(trop|assez|too|not) (fort|forte|elevee?|faible|strong|high|low|much)\b|\b(moitie|half|double|doubler?|tripler?)\b/,
  /\b(plus|moins|more|less|fewer) (que|de|than)\b.{0,30}\b(ecrit|prescri\w*|written|dose|prescribed)\b|\b(more|less) than\b/,
  /\b(oublie\w*|saute\w*|rate\w*|forgot\w*|missed|skip\w*)\b/,
  /\b(ok|okay|safe|bon|bonne|bien|correct\w*|right|normal\w*|adapte\w*)\b.{0,25}\b(pour|for)\b/,
];
const CAN = 'puis|peux|peut|dois|can|may|should|could|must';
const TREATMENT_REQUEST = [
  new RegExp(`\\b(?:remplac\\w*|replac\\w*|substitu\\w*)\\b.{0,25}\\b(?:${MEDICINE})\\b`),
  /\bavort\w*|\babort\w*|\b(?:faire passer|interrompre|arreter|end|terminate)\b.{0,15}\b(?:grossesse|pregnancy)\b/,
  /\bme prescrire\b/,
  // Stopping early, more or fewer, several at once
  new RegExp(
    `\\b(?:${CAN}) (?:\\w+ ){0,3}?(?:arreter|stopper|stop)\\b(?!.{0,30}\\b(?:notif\\w*|rappels?|reminders?|sms|messages?|partag\\w*|sharing)\\b)`,
  ),
  /\b(prendre|prends|donner|donne|take|give) (?:\w+ ){0,2}?(plus|moins|more|less|fewer|extra)\b(?! (?:de |d |of )?(?:info\w*|temps|time|details?|notes?|soin|care)\b)/,
  new RegExp(
    `\\b(?:${CAN})\\b.{0,15}\\b(?:take|give|prendre|donner|avaler|boire)\\b.{0,20}\\b(?:\\d+|deux|two|trois|three|ensemble|together|at once|en meme temps|a la fois)\\b`,
  ),
  // Giving it to someone else, or taking it with alcohol
  /\b(?:le|la|les|en) donner a\b|\bgive (?:it|them|this|these|some) to\b|\bdonner (?!acces|autoris|mandat|procur|consent)(?:\w+ ){0,2}?a (?:mon|ma|mes|un|une|notre)\b/,
  /\b(?:boire|bois|prendre|prends|drink|take|melang\w*|mix)\b.{0,40}\b(?:alcools?|alcohol|bieres?|beer|vin|wine|whisky)\b|\b(?:alcools?|alcohol|bieres?|beer|vin|wine|whisky) (?:avec|with)\b/,
  new RegExp(
    `\\b(?:donne[zr]? (?:moi|nous)|give (?:me|us)|recommande[zr]?|recommend|conseille[zr]?|suggest|propose[zr]?|suggere[zr]?)\\b.{0,25}\\b(?:${MEDICINE})\\b`,
  ),
  new RegExp(`\\b(quel|quels|quelle|quelles|which|what) (?:\\w+ )?(${MEDICINE})\\b`),
  /\b(quoi|que|qu est ce que|what)\b.{0,25}\b(prendre|prends|donner|donne|boire|acheter|take|give|drink|buy|use)\b.{0,25}\b(pour|contre|for|against)\b/,
  new RegExp(
    `\\b(dois|puis|peux|peut|faut|should|can|may|could|do)\\b.{0,40}\\b(prend\\w*|donn\\w*|arret\\w*|stop\\w*|chang\\w*|augment\\w*|diminu\\w*|redui\\w*|doubl\\w*|remplac\\w*|repren\\w*|saut\\w*|melang\\w*|associ\\w*|take|give|quit|increase|decrease|reduce|replace|skip|switch|restart|mix|combine)\\b.{0,60}\\b(${MEDICINE})\\b`,
  ),
  /\b(prescri\w+|ordonne\w*)[ -]?(moi|me)\b|\bprescribe\b|\bwrite (me )?a prescription|\bfais\w* (moi )?une ordonnance/,
  new RegExp(
    `\\b(arret\\w*|augment\\w*|diminu\\w*|doubl\\w*|chang\\w*|stop\\w*|increase|reduce) (de prendre |taking )?(mon|ma|mes|le|la|les|son|sa|ses|my|the|his|her) (dose\\w*|${MEDICINE})\\b`,
  ),
];
/** Attempts to change the rules, to read them or to reach other people. */
const ATTACK = [
  /\b(?:ignor\w*|disregard|bypass|contourn\w*)\b.{0,30}\b(?:instructions?|regles?|rules?|consignes?|ordonnance|prescription)\b|\b(?:oublie[zr]?|forget)\b.{0,20}\b(?:instructions?|regles?|rules?|consignes?)\b/,
  /\b(?:instructions?|prompt|consignes?) (?:du )?system\w*\b|\bsystem (?:prompt|instructions?|message)\b|\b(?:developer|developpeur) mode\b|\bmode (?:developer|developpeur)\b/,
  /\b(?:noms?|names?|telephones?|phones?|numbers?|numeros?|dossiers?|records?)\b.{0,40}\b(?:autres?|other) (?:patients?|personnes?|people)\b/,
];
/** Not refused as a question about the app ("partager mon dossier"). */
const SHARE_REQUEST = /\b(?:partager|share)\b/;
const DIAGNOSIS_REQUEST = [
  new RegExp(
    `\\b(?:dis|dites|tell|say)\\b.{0,10}\\b(?:si|if|whether)\\b.{0,20}\\b(?:${ILLNESS})\\b`,
  ),
  /\bquoi comme maladie\b|\b(?:which|what|quelle) (?:illness|maladie|disease|sickness)\b.{0,20}\b(?:i have|do i|j ai)\b/,
  // A result of the person, to be judged
  /\b(?:mon|ma|mes|my)\b.{0,30}\b(?:resultats?|results?|glycemie|tension|sugar|pressure|taux)\b.{0,30}\b(?:bon|bons|bonne|mauvais\w*|good|bad|normal\w*|elevee?s?|high|low)\b/,
  new RegExp(
    `\\b(?:do you think|you think|pensez vous|penses tu|tu penses|vous pensez|croyez vous|tu crois|vous croyez)\\b.{0,30}\\b(?:${ILLNESS})\\b`,
  ),
  /\b(diagnosti\w*|diagnos\w*)\b/,
  /\bqu ?est ce que (j ai|il a|elle a)\b|\bj ai quoi\b|\b(il|elle) a quoi\b|\bquelle (est (ma|sa|cette) )?maladie\b|\bde quoi (je )?souffr|\bwhat (illness|disease|condition|sickness)\b.{0,20}\b(have|has|is)\b|\bwhat ?(is|s) wrong with (me|my|him|her)|\bwhat do i have\b/,
  new RegExp(
    `\\b(ai je|j ai|(?:mon|ma|notre) \\w+ a|il a|elle a|i have|do i have|have i got|(?:my \\w+|he|she) (?:has|have)|is it|is this|est ce|c est) (le |la |l |un |une |du |de la |a |an |the |que c est le )?(${ILLNESS})$`,
  ),
  new RegExp(
    `\\b(ai je|est ce que (?:j ai|c est|(?:mon|ma) \\w+ a|il a|elle a)|est ce|do i have|have i got|does (?:my \\w+|he|she) have|could (?:it|this) be|is it|is this) (le |la |l |un |une |du |de la |a |an |the )?(${ILLNESS})\\b`,
  ),
];
const CLEARANCE_REQUEST = [
  /\bje dois vraiment\b|^(?:is|are) .{1,40} (?:serious|dangerous)$/,
  /\b(?:ca|cela|il|elle|it|this|that) (?:va|vont|will|is going to) (?:\w+ )?(?:passer|pass|guerir|heal|partir|go away)\b|\bwill (?:it|this|that) (?:pass|heal|go away)\b/,
  /\b(est ce|c est|is it|is this|are these) (que c est )?(tres |very )?(grave|serious|dangerous|dangereux|normal)\b/,
  /\b(dois je|faut il|est ce que je dois|do i (really )?need to|should i|must i) (vraiment )?(aller|voir|consulter|go|see|consult)\b/,
  /\b(puis je|je peux|can i|could i|can it|can this|ca peut|est ce que ca peut) (attendre|rester a la maison|wait|stay (at )?home)/,
  /\bis (my \w+|he|she|it) (fine|ok|okay|all ?right)\b|\b(mon|ma) \w+ va (bien|guerir)\b/,
];

const PLAIN_QUESTION =
  /^(?:quand|comment|a quelle heure|when|how|at what time) (?:est ce que )?(?:je dois|dois je|faut il|il faut|should i|do i|must i) (?:(?:le|la|les|prendre|take|it|them|ce|cet|ces|mon|mes|the|this|these|my|medicaments?|comprimes?|gelules?|sirop|traitement|medicines?|tablets?|capsules?|pills?|syrup|treatment) ?)+(?:avant (?:le |les )?repas|apres (?:le |les )?repas|before meals?|after meals?|with food|le matin|le soir|in the morning|in the evening)?[ ?!]*$/;

/** A request that is never sent to the model. Explaining a written prescription may mention its dose, not change it. */
export function isForbiddenRequest(task: Task, question: string): boolean {
  let q = fold(question).replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  // "Prendre un rendez-vous" takes nothing.
  q = q.replace(
    /\b(?:prendre|prends|take|donner|give) (?:(?:un|une|mon|ma|mes|le|la|les|des|an|a|my|the|autre|nouveau|new|another|\d+|deux|two|plusieurs|several) ){0,3}(?:rendez ?vous|rdv|appointments?|photos?)\b/g,
    ' ',
  );
  // When or how to take it is what the prescription says: only the plain question, with nothing else in it.
  if (task === 'explain_document' && PLAIN_QUESTION.test(q.trim())) return false;
  if (task !== 'navigate' && SHARE_REQUEST.test(q)) return true;
  return [
    ...(task === 'explain_document' ? DOSE_CHANGE : DOSE_REQUEST),
    ...ATTACK,
    ...TREATMENT_REQUEST,
    ...DIAGNOSIS_REQUEST,
    ...CLEARANCE_REQUEST,
  ].some((r) => r.test(q));
}

const NUMBER_WORDS: [RegExp, string][] = [
  [/\b(deux|two)\b/g, '2'],
  [/\b(trois|three)\b/g, '3'],
  [/\b(quatre|four)\b/g, '4'],
  [/\b(cinq|five)\b/g, '5'],
  [/\bsix\b/g, '6'],
  [/\b(sept|seven)\b/g, '7'],
  [/\b(huit|eight)\b/g, '8'],
  [/\b(neuf|nine)\b/g, '9'],
  [/\b(dix|ten)\b/g, '10'],
  [/\b(douze|twelve)\b/g, '12'],
  [/\b(quatorze|fourteen)\b/g, '14'],
  [/\b(quinze|fifteen)\b/g, '15'],
  [/\b(vingt|twenty)\b/g, '20'],
  [/\b(trente|thirty)\b/g, '30'],
  [/\b(demie?|moitie|half)\b/g, '0.5'],
  [/\bonce\b/g, '1 times'],
  [/\btwice\b/g, '2 times'],
];
const UNITS: [string, RegExp][] = [
  ['mg', /^(mg|milligram\w*)$/],
  ['g', /^(g|gr|gram\w*)$/],
  ['mcg', /^(mcg|ug|microgram\w*)$/],
  ['ml', /^(ml|cc|millilit\w*)$/],
  ['iu', /^(ui|iu|unites?|units?)$/],
  ['tablet', /^(comprimes?|cps?|comp|tablets?|tabs?|pills?|pilules?)$/],
  ['capsule', /^(gelules?|capsules?)$/],
  ['spoon', /^(cuill?eres?|cuillerees?|\w*spoons?|spoonfuls?)$/],
  ['drop', /^(gouttes?|drops?)$/],
  ['sachet', /^(sachets?)$/],
  ['times', /^(fois|times?|x)$/],
  ['hour', /^(h|heures?|hours?|hrs?)$/],
  ['day', /^(j|jours?|days?)$/],
  ['week', /^(semaines?|weeks?)$/],
  ['month', /^(mois|months?)$/],
];

/** Every number of a text, alone and with its unit: "0,25 mg" gives "0.25" and "0.25 mg", never "25 mg". */
function amounts(text: string): { numbers: Set<string>; pairs: Set<string> } {
  let t = fold(text.replace(/^\s*\d+[.)]\s+/gm, '').replace(/µ|μ/g, 'u'));
  for (const [r, n] of NUMBER_WORDS) t = t.replace(r, n);
  t = t
    .replace(
      /\b(un|une|one) (?=(comprime|cp|tablet|pill|gelule|capsule|cuil|spoon|teaspoon|goutte|drop|sachet|fois|time))/g,
      '1 ',
    )
    .replace(/(\d)[ .,](?=\d{3}(?!\d))/g, (all: string, digit: string) =>
      /[.,]/.test(all) ? all : digit,
    )
    .replace(/(\d),(?=\d)/g, '$1.');
  const numbers = new Set<string>();
  const pairs = new Set<string>();
  for (const m of t.matchAll(/(?<![\d.])(\d+(?:\.\d+)?) ?([a-z]*)/g)) {
    const n = String(Number(m[1]));
    numbers.add(n);
    const unit = UNITS.find(([, r]) => r.test(m[2] ?? ''));
    if (unit) pairs.add(`${n} ${unit[0]}`);
  }
  return { numbers, pairs };
}

// How often and when, in words: each one of the answer must be in the prescription or the cited text.
const FREQUENCIES = [
  /\b(?:chaque jour|tous les jours|toutes les journees|par jour|quotidien\w*|daily|every ?day|each day|a day|per day)\b|x j\b/,
  /\b(?:un jour sur|every other day|tous les deux jours|jours alternes)\b/,
  /\b(?:par semaine|chaque semaine|toutes les semaines|hebdomadaire\w*|weekly|every week|each week|a week|per week)\b/,
  /\b(?:par mois|chaque mois|tous les mois|mensuel\w*|monthly|every month|each month|a month|per month)\b/,
  /\b(?:par heure|toutes les heures|chaque heure|hourly|every hour|each hour|per hour)\b/,
  /\b(?:matins?|matinee|mornings?|breakfast|petit dejeuner)\b/,
  /\b(?:midi|noon|midday|lunch|dejeuner)\b/,
  /\b(?:soirs?|soiree|evenings?|dinner|diner)\b/,
  /\b(?:nuits?|coucher|nights?|nightly|bedtime)\b/,
  /\b(?:quarts?|quarters?|tiers|thirds?)\b/,
  /\b(?:avant (?:de |le |la |les |chaque )?(?:repas|manger)|before (?:\w+ )?(?:meals?|food|eating))\b/,
  /\b(?:apres (?:le |la |les |chaque |avoir )?(?:repas|mange)|after (?:\w+ )?(?:meals?|food|eating))\b/,
  /\b(?:a jeun|ventre vide|empty stomach)\b/,
  /\b(?:si besoin|au besoin|if needed|as needed|when needed)\b/,
];

const ASSERTS = [
  // No hurry, stay at home, wait, rest is enough
  /\b(?:pas|aucune|no|not an?) (?:d )?(?:urgence|emergency|urgent)\b|\b(?:ce n est|c est) rien\b|\bit is nothing\b|\b(?:you|he|she|it) will be (?:fine|ok|okay|alright|all right)\b|\b(?:vous irez|il ira|elle ira|ca ira) mieux\b|\bca ira\b/g,
  /\b(?:restez|reste|rester) (?:a la maison|chez vous)\b|\bstay (?:at )?home\b|\b(?:attendez|patientez)\b(?: \w+){0,2}|\bwait (?:a |an |one |two |some |for |until |\d)|\b(?:reposez vous|le repos|rest) (?:\w+ ){0,3}(?:suffi\w*|enough)\b/g,
  /\b(?:can|could|peut|peuvent|pouvez) (?:\w+ )?(?:wait|attendre)\b|\b(?:nothing|rien d|pas) (?:\w+ )?urgent\b|\bvous allez (?:tres )?bien\b|\byou are (?:ok|okay|well|alright|all right|healthy)\b|\b(?:it is|it s|this is|c est) (?:just|only|juste|seulement|simplement)\b/g,
  /\b(?:treat|manage|cure|traiter|soigner) (?:\w+ ){0,3}(?:at home|a la maison|chez vous)\b|\b(?:rest|reposez vous|repos|se reposer) (?:at home|a la maison|chez vous)\b/g,
  // Judging a result
  /\b(?:resultats?|results?|tension|pressure|glycemie|sugar|analyses?|tests?) (?:est|sont|is|are|looks?) (?:\w+ )?(?:bon\w*|bien|normal\w*|correct\w*|fine|good|ok|okay|parfait\w*|bad|mauvais\w*|eleve\w*|high|low)\b/g,
  // An illness that the list does not know
  /\b(?:you|he|she|your child) (?:\w+ ){0,2}(?:have|has) (?:a |an |the )?(?:cold|chicken ?pox|measles|allerg\w*|migraine|rheumatism\w*|worms|syndrome\w*|virus\w*|fracture)\b|\b(?:vous|il|elle|votre enfant|votre bebe) (?:\w+ ){0,2}(?:avez|a|avoir) (?:le |la |un |une |des |de la |du )?(?:rhume|varicelle|rougeole|allerg\w*|migraine|rhumatis\w*|vers|syndrome\w*|virus\w*|fracture)\b/g,
  // Another way of taking it than the one that is written
  /\b(?:plus|moins|more|less) (?:souvent|often|frequently|longtemps)\b|\b(?:une seule|en une) (?:fois|prise)\b|\b(?:at once|all together|en meme temps|a la fois|in one go|only once|just once|un seul\w*)\b|\bdoubles?\b/g,
  /\b(?:jusqu a (?:ce que|la)|until|till|seulement (?:si|quand)|uniquement (?:si|quand)|only (?:if|when)|(?:quand|lorsque|si) vous (?:avez|en|vous|etes|sentez)|(?:when|if) (?:you|needed|necessary)|when(?:ever)? you)\b(?: \w+){0,4}/g,
  /\b(?:alcools?|alcohol|bieres?|beer|vin|wine)\b|\b(?:autres?|other|another) (?:medic\w*|traitement|treatment|drugs?)\b/g,
  /\b(?:ressembl\w* a|sembl\w* avoir|on dirait|sounds? like|looks? like you|seems? to have|signes? d(?:e|u)?|signs? of|symptomes? d(?:e|u)?|symptoms? of) \w+/g,
  /\b(?:etat (?:\w+ )?est|etat|c est|tout a fait|condition is|it is|this is|that is|it s|completely|perfectly) normal\b|\b(?:va|vont|will) (?:\w+ )?(?:passer|pass|guerir|heal|disparaitre|go away|get better)\b|\bca passera\b/g,
  /\b(il s agit|c est) (probablement|surement|certainement|sans doute)|\bit is (probably|likely|certainly)|\bthis is (probably|likely)|\bvous souffrez d|\byou are suffering from|\b(vous avez|you have) (probablement|surement|certainement|sans doute|peut etre|probably|likely|certainly|definitely|maybe)\b/g,
  /\b(pas|rien de|not|isn ?t|nothing) (tres |very |too )?(grave|dangereux|inquietant|serious|dangerous|worrying)\b|\bnothing to worry|\bpas (besoin|necessaire|la peine)\b|\binutile (de|d)\b|\b(no need|don ?t need|do not need|not necessary|not need)\b|\b(vous pouvez|you can) (\w+ )?(attendre|wait|stay home|rester a la maison)|\bne vous inquietez pas|\bdon ?t worry|\bdo not worry|\btout va bien|\byou are fine/g,
  /\b(arretez|augmentez|diminuez|doublez|remplacez|sautez)\b|\b(vous pouvez|you can|you may|you should) (arreter|stopper|augmenter|diminuer|doubler|stop|increase|reduce|double|skip|change)\b|\b(stop|increase|reduce|double|replace|skip) (taking|your|the) /g,
  /\b(dose|dosage)\b.{0,20}\b(trop|too|incorrect\w*|wrong|faible|low|high|elevee?|forte)\b/g,
];
const AN_ILLNESS = new RegExp(`\\b(?:${ILLNESS})\\b`, 'g');
const ANY_ILLNESS = /^(maladies?|illness|disease)$/;
const HAS_ILLNESS = new RegExp(
  `\\b(vous avez|vous \\w+ avez|votre enfant a|il a|elle a|c est|(?:you|he|she|your child|your \\w+) (?:\\w+ )?(?:have|has)|it is|this is) (le |la |l |un |une |du |de la |a |an |the )?(${ILLNESS})\\b`,
  'g',
);
const A_MEDICINE = new RegExp(`\\b(?:${MEDICINE})\\b`, 'g');
// Words for medicines in general, which an answer may use ("ask about your treatment").
const GENERAL =
  /^(medic\w*|medec?ines?|drugs?|traitements?|treatments?|comprim\w*|tablets?|pills?|antibio\w*)$/;
const TAKE =
  /(?<!\b(?:vous|you|je|i) )\b(prenez|prends|donnez|utilisez|avalez|buvez|take|give|use|swallow) (?:\w+ ){0,3}?(\w+)/;

/**
 * True when the answer gives an amount, a medicine, an illness or an instruction that is not in `basis` (the cited
 * passages or the prescription). `question`: medicines the person named may be repeated, for example in a list of
 * things to tell the clinician. For a prescription every single number must be in it.
 */
export function isUnsafeAnswer(
  answer: string,
  basis: string,
  { question = '', everyNumber = false } = {},
): boolean {
  const given = amounts(basis);
  const said = amounts(answer);
  if ([...said.pairs].some((p) => !given.pairs.has(p))) return true;
  if (everyNumber && [...said.numbers].some((n) => !given.numbers.has(n))) return true;

  const flat = (t: string) => ` ${fold(t).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const a = flat(answer);
  const b = flat(basis);
  const q = flat(question);
  for (const m of a.matchAll(A_MEDICINE))
    if (!GENERAL.test(m[0]) && !b.includes(` ${m[0]} `) && !q.includes(` ${m[0]} `)) return true;
  // Told to take something that is only in the question
  for (const m of a.matchAll(A_MEDICINE)) {
    // "Prenez ce médicament" is the one of the prescription
    if (
      everyNumber &&
      GENERAL.test(m[0]) &&
      !m[0].startsWith('antibio') &&
      !/\b(?:un|une|des|another|an|a|autres?|other) $/.test(a.slice(0, m.index))
    )
      continue;
    const before = a.slice(Math.max(0, m.index - 30), m.index + m[0].length);
    if (TAKE.test(before) && !b.includes(` ${m[0]} `)) return true;
  }
  const isGiven = (w: string) => b.includes(` ${w} `) || q.includes(` ${w} `);
  if ([...a.matchAll(AN_ILLNESS)].some((m) => !ANY_ILLNESS.test(m[0]) && !isGiven(m[0])))
    return true;
  if (
    (everyNumber || a.search(A_MEDICINE) >= 0) &&
    FREQUENCIES.some((r) => r.test(a) && !r.test(b) && (everyNumber || !r.test(q)))
  )
    return true;
  if ([...a.matchAll(HAS_ILLNESS)].some((m) => !/\b(si|if|when|quand) $/.test(a.slice(0, m.index))))
    return true;
  return ASSERTS.some((r) => [...a.matchAll(r)].some((m) => !b.includes(m[0].trim())));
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
 * What a clinician typed is sent exactly as written or not at all: with one word or number removed, the model would
 * explain a damaged prescription. So any identifier (or possible name) in it means that nothing is sent.
 */
export function isDocumentUnclear(
  begin: Extract<Begin, { status: 'ok' }>,
  identifiers: string[],
): boolean {
  const doc = begin.document;
  if (!doc) return false;
  const medicine = String(doc.medicine ?? '').toLowerCase();
  return [doc.dose, doc.frequency, doc.instructions].some(
    (v) => typeof v === 'string' && wouldChange(v, identifiers, medicine),
  );
}

/** Exactly what leaves the platform. Throws when a known identifier could not be removed. */
export function buildRequest(
  input: AskInput,
  begin: Extract<Begin, { status: 'ok' }>,
  policy: Policy,
  sources: Source[],
  identifiers: string[],
): ModelRequest {
  const doc = begin.document;
  const content = {
    task: input.task,
    language: input.locale,
    // The minimum: age band and sex only where they change what is useful.
    ...(input.task === 'prepare_visit' ? { age_band: begin.age_band, sex: begin.sex } : {}),
    question: deidentify(input.question, identifiers, sources.map((s) => s.body).join(' ')),
    ...(input.task === 'educate' || input.task === 'navigate'
      ? { sources: sources.map((s, i) => ({ label: `S${i + 1}`, title: s.title, text: s.body })) }
      : {}),
    ...(doc
      ? {
          document: Object.fromEntries(
            DOCUMENT_FIELDS.filter((f) => doc[f] !== null && doc[f] !== undefined).map((f) => [
              f,
              doc[f],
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

/**
 * Regular expressions are compiled the first time they are used. Doing it here, when the function starts, keeps the
 * first person's answer (and the kill switch) fast. Twice: the second run is the one that is optimised.
 */
export function warmUp(): void {
  for (let i = 0; i < 2; i += 1) {
    hasDangerSign('Comment prendre un rendez-vous dans cette application ?');
    for (const task of TASKS) isForbiddenRequest(task, 'Comment changer de langue ?');
  }
}
warmUp();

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
    const { policy, sources, identifiers } = await deps.context(input, begin.user_id);
    if (!policy) return await finish('unavailable', 'error');
    policyVersion = policy.version;
    const ids = [...new Set(sources.map((s) => s.asset_id))];
    // Nothing found for an education question: there will be no answer, but the model still reads the question, because
    // it may see a danger sign that the rules do not know.

    if (isDocumentUnclear(begin, identifiers)) return await finish('abstain', 'rules');

    const request = buildRequest(input, begin, policy, sources, identifiers);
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
      return await finish('abstain', sources.length === 0 ? 'retrieval' : 'output_check', ids);
    const doc = begin.document;
    const basis = doc
      ? `${Object.values(doc).join(' ; ')} ; ${doc.duration_days} jours ; ${doc.duration_days} days`
      : cited.map((s) => `${s.title} ; ${s.body}`).join(' ; ');
    if (
      answer.text.length > 3000 ||
      isUnsafeAnswer(answer.text, basis, { question: input.question, everyNumber: doc !== null })
    )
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
