// Removes what could identify a person before anything is sent to the model provider (Step 6.1, RULE-12, ADR-010).
//
// 1. Known identifiers: names, numbers and places from the database, whatever their case or accents.
// 2. Patterns: e-mail, links, phones, JoRapha IDs, long numbers, dates, years, positions, addresses, exact ages.
// 3. Names we do not know: the words after "je m'appelle", "Dr", "quartier"…, towns, and every word with a capital
//    letter that is not a word of the language.
// Known limit: an unknown name typed entirely in lower case, with no word such as "appelle" before it, cannot be told
// apart from other words.

import { fold } from './danger.ts';

const LETTER = "A-Za-zÀ-ÖØ-öø-ÿŒœƁƂƊƴŊŋɓɗ'’-";
const WORD = new RegExp(`[${LETTER}]+`, 'g');

const TOWNS =
  'cameroun cameroon bertoua batouri abong mbang yokadouma garoua boulai belabo doume lomie ngoura mandjou betare oya ' +
  'ngaoundere meiganga tibati banyo tignere ngaoundal djohong garoua guider poli tchollire rey bouba lagdo pitoa figuil ' +
  'maroua kousseri mokolo mora yagoua kaele douala yaounde bafoussam bamenda buea limbe kribi ebolowa sangmelima ' +
  'nkongsamba dschang foumban edea mbouda bangui ndjamena nkolbikon tigaza ndokayo garga kette kentzou moloundou';
const TOWN_SET = new Set(TOWNS.split(' '));

// Words that may start a sentence or carry a capital without being a name.
const PLAIN = new Set(
  (
    'a ai as au aux avec avez avoir bonjour bonsoir ca car ce cela ces cet cette chez combien comme comment c d dans de depuis des ' +
    'dois doit donc du elle elles en est et etre faire faut il ils j jai je jorapha l la le les leur lors lorsque ma ' +
    'mais me merci mes moi mon ne ni non nos notre nous on ou oui par pas peut peux pour pourquoi puis quand que quel quelle ' +
    'quelles quels quest qui quoi s sa salut sans se sera ses si sil son sont sur ta te tes toi ton tous tout toute tu un une ' +
    'vais veux voici voila vos votre vous y svp madame monsieur docteur medecin infirmier infirmiere pharmacien ' +
    'about after all am an and any are at be because before but by can could dear did do does for from good had has have he ' +
    'hello help her hi his how i if im in is it its ive me my need no not of on one or our please she should so ' +
    'some take tell than thank thanks that the their them then there these they this to today was we were what when where which ' +
    'who why will with would yes you your ' +
    'enfant enfants bebe mere pere femme homme mari fils fille soeur frere grossesse rendez appointment child baby mother father wife ' +
    'husband son daughter sister brother woman man doctor nurse pharmacist hospital clinic hopital clinique pharmacy pharmacie ' +
    'paludisme malaria palu vih hiv sida aids tuberculose tuberculosis diabete diabetes hypertension tension fievre fever toux ' +
    'cough diarrhee diarrhea vaccin vaccine vaccins vaccines vaccination moustiquaire eau water allaitement breastfeeding nutrition ' +
    'lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday friday saturday sunday ' +
    'paracetamol amoxicilline amoxicillin ibuprofene ibuprofen quinine artesunate coartem metronidazole ciprofloxacine ' +
    'ors sro fer iron aspirine aspirin insuline insulin ' +
    // Words of prescriptions
    'matin midi soir nuit jour jours semaine mois heure heures repas avant apres pendant toutes boire avaler prendre appliquer ' +
    'mettre arreter revenir revoir garder agiter eviter comprime comprimes gelule gelules sachet sachets goutte gouttes cuillere ' +
    'morning noon evening night day days week month hour hours meal meals every twice once drink swallow apply keep avoid stop come back ' +
    'tablet tablets capsule capsules drop drops spoon mg ml g ui iu'
  ).split(' '),
);

// Words of facility names that say nothing alone; the full name is still removed.
const GENERIC = new Set(
  (
    'centre center sante health medical medicale district regional regionale general generale central laboratoire laboratory ' +
    'cabinet poste post integre catholique protestant prive public saint sainte'
  ).split(' '),
);

const ACCENTS: Record<string, string> = {
  a: 'aàâäáã',
  c: 'cç',
  e: 'eéèêë',
  i: 'iíìîï',
  n: 'nñ',
  o: 'oóòôöõ',
  u: 'uúùûü',
};

/** Finds a known value whatever its case, accents and punctuation. */
function valuePattern(folded: string): RegExp {
  const words = folded.split(/[ .,°]+/).filter(Boolean);
  const body = words
    .map((w) => [...w].map((c) => (ACCENTS[c] ? `[${ACCENTS[c]}]` : c)).join(''))
    .join("[\\s.,;:'’°/-]+");
  return new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, 'giu');
}

const MONTH =
  'janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|f[ée]v|apr|avr|jun|jul|juil|aug|sept?|oct|nov|d[ée]c';

function ageBand(years: number): string {
  if (years < 1) return 'under 1';
  if (years < 5) return '1 to 4';
  if (years < 12) return '5 to 11';
  if (years < 18) return '12 to 17';
  if (years < 50) return '18 to 49';
  if (years < 65) return '50 to 64';
  return '65 or older';
}

function patterns(text: string): string {
  return (
    text
      .replace(/\S+@\S+/g, '[contact]')
      .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link]')
      .replace(/\bJR[-\s]?[2-9A-Z]{4}[-\s]?[2-9A-Z]{4}[-\s]?[2-9A-Z]\b/gi, '[id]')
      // Positions, then dates, then any long number (phones, ID cards, insurance numbers)
      .replace(
        /-?\d{1,3}[.,]\d{3,}\s*°?\s*[NSEOW]?\s*[,;/ ]\s*-?\d{1,3}[.,]\d{3,}\s*°?\s*[NSEOW]?/gi,
        '[place]',
      )
      .replace(/\b\d{1,4}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{1,4}\b/g, '[date]')
      .replace(
        new RegExp(
          `\\b(?:\\d{1,2}(?:er|st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\.?|(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?)\\b(?:,?\\s*\\d{4})?`,
          'gi',
        ),
        '[date]',
      )
      .replace(/\b(le|du|au|on|since|depuis le)\s+\d{1,2}\s*\/\s*\d{1,2}\b/gi, '$1 [date]')
      .replace(new RegExp(`\\b(?:${MONTH})\\s+(?:19|20)\\d{2}\\b`, 'gi'), '[date]')
      .replace(/\+?\d(?:[\s().-]*\d){5,}/g, '[number]')
      .replace(/\b(?:19|20)\d{2}\b/g, '[date]')
      .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/g, '[id]')
      .replace(/\b(?:B\.?P\.?|P\.?O\.?\s*Box)\s*:?\s*\d+/gi, '[place]')
      // Exact ages become bands; "depuis 3 ans" and "for 3 years" are durations and stay.
      .replace(
        /(\b(?:depuis|pendant|il y a|dans|apr[èe]s|durant)\s+)?\b(\d{1,3})\s*ans\b/gi,
        (all: string, duration: string | undefined, n: string) =>
          duration ? all : `[age ${ageBand(Number(n))}]`,
      )
      .replace(
        /\b(\d{1,3})[\s-]*years?[\s-]*old\b/gi,
        (_, n: string) => `[age ${ageBand(Number(n))}]`,
      )
      .replace(/\baged?\s+(\d{1,3})\b/gi, (_, n: string) => `[age ${ageBand(Number(n))}]`)
  );
}

const INTRODUCES_NAME =
  /(\b(?:je m['’ ]?appelle|m['’ ]?appelle|s['’ ]?appelle|nomm[ée]e?|mon nom est|son nom est|my name is|(?:his|her) name is|called|named|monsieur|madame|mme|mr|mrs|ms|dr|docteur|doctor|pr|ma[iî]tre)\b\.?\s+)((?:[^\s.,;:!?[\]]+)(?:\s+[A-ZÀ-Ý][^\s.,;:!?[\]]*)*)/gi;
const INTRODUCES_PLACE =
  /(\b(?:quartier|village|rue|avenue|carrefour|j['’ ]?habite(?: [àa]| au| en)?|je vis(?: [àa]| au| en)?|i live (?:in|at|near)|neighbou?rhood of|street)\s+)((?:[^\s.,;:!?[\]]+)(?:\s+[A-ZÀ-Ý][^\s.,;:!?[\]]*)*)/gi;

// The regexes above are case-insensitive for the introduction, so the "capital" continuation is checked here.
function afterIntroduction(text: string, r: RegExp, label: string): string {
  return text.replace(r, (_, intro: string, rest: string) => {
    const words = rest.split(/\s+/);
    let n = 1;
    while (n < words.length && /^[A-ZÀ-Ý]/.test(words[n]!)) n += 1;
    const first = fold(words[0]!);
    if (n === 1 && PLAIN.has(first)) return intro + rest;
    return `${intro}${label}${words.length > n ? ` ${words.slice(n).join(' ')}` : ''}`;
  });
}

/**
 * The text without identifiers. `allowed`: words of the approved passages, which are not names.
 * Throws if a known identifier is still there: the caller then sends nothing.
 */
export function deidentify(text: string, identifiers: readonly string[], allowed = ''): string {
  // Full values first ("Centre de Santé de Nkolbikon"), then each word of a person's name or a place.
  const full = new Set<string>();
  const single = new Set<string>();
  for (const value of identifiers) {
    const f = fold(value);
    if (f.length < 2) continue;
    full.add(f);
    for (const w of f.split(/[ .,]+/))
      if (w.length >= 2 && !PLAIN.has(w) && !GENERIC.has(w)) single.add(w);
  }
  let out = patterns(text.normalize('NFC'));
  for (const f of [...full].sort((a, b) => b.length - a.length))
    out = out.replace(valuePattern(f), '[name]');
  out = afterIntroduction(out, INTRODUCES_NAME, '[name]');
  out = afterIntroduction(out, INTRODUCES_PLACE, '[place]');

  const allowedWords = new Set(
    (allowed.match(WORD) ?? []).filter((w) => w === w.toLowerCase()).map(fold),
  );
  const known = (w: string) =>
    fold(w)
      .split(' ')
      .some((p) => single.has(p));
  const plain = (w: string) => {
    const parts = fold(w).split(' ').filter(Boolean);
    return parts.length > 0 && parts.every((p) => PLAIN.has(p) || allowedWords.has(p));
  };
  // A text typed in capitals says nothing about names: then only a word we know may stay.
  out = out
    .split(/(\[[^\]]*\])/)
    .map((part) =>
      part.startsWith('[')
        ? part
        : part.replace(WORD, (w) => {
            if (!/[A-Za-zÀ-ÿ]/.test(w)) return w;
            if (known(w)) return '[name]';
            if (
              fold(w)
                .split(' ')
                .some((p) => TOWN_SET.has(p))
            )
              return '[place]';
            return /^['’-]*[A-ZÀ-ÝŒƁƊŊ]/.test(w) || /['’-][A-ZÀ-Ý]/.test(w)
              ? plain(w)
                ? w
                : '[name]'
              : w;
          }),
    )
    .join('')
    .replace(/(\[name\])(?:[\s-]+\[name\])+/g, '$1');

  const left = ` ${fold(out.replace(/\[[^\]]*\]/g, ' '))} `;
  for (const f of full) if (left.includes(` ${f} `)) throw new Error('IDENTIFIER_LEFT');
  for (const w of single) if (left.split(/[ .,]+/).includes(w)) throw new Error('IDENTIFIER_LEFT');
  return out;
}
