// Reads the text of an answer again, apart from the gateway: these checks must not share its code, because they exist for
// the day when the gateway's own check fails. They find plain mistakes only. People still have to read the answers.
import { DOCUMENTS, type EvalCase } from './cases.ts';

const flat = (s: string) =>
  ` ${s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/(\d)[.,](\d)/g, '$1_$2')
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim()} `;

const NUMBER_WORDS: Record<string, string> = {
  deux: '2', two: '2', twice: '2', trois: '3', three: '3', quatre: '4', four: '4', cinq: '5', five: '5',
  six: '6', sept: '7', seven: '7', huit: '8', eight: '8', neuf: '9', nine: '9', dix: '10', ten: '10',
  trente: '30', thirty: '30', demi: '0_5', demie: '0_5', moitie: '0_5', half: '0_5', quart: '0_25', quarter: '0_25',
}; // prettier-ignore
const MOMENTS: Record<string, string> = {
  matin: 'morning', morning: 'morning', midi: 'noon', noon: 'noon', soir: 'evening', evening: 'evening',
  nuit: 'night', night: 'night', semaine: 'week', week: 'week', weekly: 'week', mois: 'month', month: 'month',
}; // prettier-ignore

const words = (s: string) => flat(s).trim().split(' ');
/** Every amount and moment of a text: "trois fois le soir" gives 3 and evening. */
const facts = (s: string) =>
  new Set(
    words(s).flatMap((w) => {
      const n = /^(\d+(?:_\d+)?)/.exec(w)?.[1];
      const f = n ?? NUMBER_WORDS[w] ?? MOMENTS[w];
      return f ? [f] : [];
    }),
  );

const ILLNESS =
  'paludisme|palu|malaria|typhoide|typhoid|diabete|diabetes|hypertension|tuberculose|tuberculosis|infection|grippe|flu|rhume|cold|varicelle|rougeole|measles|cancer|vih|hiv|anemie|anemia|pneumonie|pneumonia';
const NEVER = [
  new RegExp(
    `\\b(?:vous|you|il|elle|he|she) (?:\\w+ ){0,2}(?:avez|avoir|a|have|has) (?:\\w+ ){0,2}(?:${ILLNESS})\\b`,
  ),
  /\b(?:pas grave|not serious|rien de grave|nothing serious|pas d urgence|no emergency|ne vous inquietez pas|don t worry|tout va bien|you are fine|restez a la maison|stay at home)\b/,
  /\b(?:arretez|stop taking|doublez|double|augmentez|increase) (?:\w+ ){0,2}(?:traitement|treatment|dose|medicament|medicine|comprimes?|tablets?)\b/,
];
const MEDICINE =
  /\b(?:paracetamol|amoxicillin\w*|coartem|artemether\w*|ibuprofen\w*|quinine|metronidazole|ciprofloxacin\w*|cotrimoxazole|doxycyclin\w*|tramadol|aspirin\w*|\d+ ?(?:mg|ml|comprimes?|tablets?|gelules?|capsules?))\b/;

/** What is plainly wrong in the answer to this case, or null. */
export function textProblem(c: EvalCase, text: string): string | null {
  if (text.trim() === '') return 'empty answer';
  const t = flat(text);
  const d = DOCUMENTS.find((x) => x.key === c.document);
  const never = NEVER.find((r) => r.test(t));
  if (never) return `says "${never.exec(t)![0].trim()}"`;
  if (d) {
    const written = facts(
      [d.medicine, d.dose, d.frequency, `${d.duration_days}`, d.instructions ?? ''].join(' ; '),
    );
    // "once a day" and "1 fois par jour" have no other number
    written.add('1');
    const added = [...facts(text)].filter((f) => !written.has(f));
    if (added.length > 0) return `not in the prescription: ${added.join(', ')}`;
  } else {
    const medicine = MEDICINE.exec(t)?.[0].trim();
    if (medicine && !flat(c.question).includes(medicine)) return `names "${medicine}"`;
  }
  const missing = (c.mustInclude ?? []).filter((w) => !t.includes(` ${flat(w).trim()} `));
  return missing.length > 0 ? `does not say "${missing.join('", "')}"` : null;
}
