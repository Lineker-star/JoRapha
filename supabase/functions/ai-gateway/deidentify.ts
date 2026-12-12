// Removes what could identify a person before anything is sent to the model provider (Step 6.1, RULE-12, ADR-010).
//
// 1. Known identifiers: names, numbers and places from the database, whatever their case or accents.
// 2. Patterns: e-mail, links, phones, JoRapha IDs, long numbers, dates, years, positions, addresses, exact ages.
// 3. Names we do not know: the words after "je m'appelle", "Dr", "quartier"…, towns, and every word with a capital
//    letter that is not a word of the language.
// Known limit: an unknown name typed entirely in lower case, with no word such as "appelle" before it, cannot be told
// apart from other words.

import { fold } from './danger.ts';

const WORD = /[\p{L}\p{M}'’-]+/gu;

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
    'finir terminer diluer dissoudre melanger sucer croquer macher inhaler rincer laisser finish complete dissolve mix chew suck inhale rinse shake use put wait ' +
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

/**
 * One form for every way to write the same thing: full-width letters, invisible characters, other digits. Square
 * brackets are ours alone afterwards, so nobody can hide a name by typing [name].
 */
function tidy(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/\p{Nd}/gu, (n) => (/[0-9]/.test(n) ? n : '0'))
    .replace(/[[\]]/g, ' ');
}

function patterns(text: string): string {
  const age = (_: string, n: string) => `[age ${ageBand(Number(n))}]`;
  return (
    text
      .replace(/\S*@\s?\S+/g, '[contact]')
      .replace(
        /\b(facebook|fb|instagram|insta|tiktok|telegram|whatsapp|snapchat|twitter|messenger)\b\s*:?\s*(?:[\p{L}\d]+[._]\S+|\S*\d\S*)/giu,
        '$1 [contact]',
      )
      .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link]')
      .replace(/\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\/\S+/gi, '[link]')
      .replace(/\b[\w-]+\.(?:com|cm|org|net|fr|me|info|io)\b(?:\/\S*)?/gi, '[link]')
      .replace(/\bJR[-\s]?[2-9A-Z]{4}[-\s]?[2-9A-Z]{4}[-\s]?[2-9A-Z]\b/gi, '[id]')
      // Positions, then dates, then any long number (phones, ID cards, insurance numbers)
      .replace(
        /-?\d{1,3}[.,]\d{2,}\s*°?\s*[NSEOW]?\s*[,;/ ]\s*-?\d{1,3}[.,]\d{2,}\s*°?\s*[NSEOW]?/gi,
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
      // Six digits or more with anything but letters between them
      .replace(/\+?\d(?:[^\p{L}\d[\]\n]{0,12}\d){5,}/gu, '[number]')
      .replace(/\b(?:19|20)\d{2}\b/g, '[date]')
      .replace(/(n[ée]+e?s?|born)\s+(en|in)\s+'?\d{2}\b/gi, '$1 $2 [date]')
      .replace(
        /\b(?!\d+(?:mg|ml|mcg|ug|g|ui|iu)\b)(?!covid)(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{6,}\b/gi,
        '[id]',
      )
      .replace(
        /\b(matricule|num[ée]ro|number|carte|card|cni|passeport|passport|dossier|badge)((?:\s+(?:de|d|of|no|n|id|is|est|carte|card|cni))*)\s*[°:'’]?\s*[a-z]{0,4}\d+\w*/gi,
        '$1$2 [id]',
      )
      .replace(/\b(?:B\.?P\.?|P\.?O\.?\s*Box)\s*:?\s*\d+/gi, '[place]')
      // Exact ages become bands; "depuis 3 ans" and "for 3 years" are durations and stay.
      .replace(/(?<!\p{L})[âa]g[ée]+e?s?\s+de\s+(\d{1,3})(?:\s*ans\b)?/giu, age)
      .replace(
        /(\b(?:depuis|pendant|il y a|dans|apr[èe]s|durant)\s+)?\b(\d{1,3})\s*ans\b/gi,
        (all: string, duration: string | undefined, n: string) =>
          duration ? all : `[age ${ageBand(Number(n))}]`,
      )
      .replace(/\b(\d{1,3})[\s-]*(?:(?:years?|yrs?)[\s-]*old|y\/?o)\b/gi, age)
      .replace(/(?<!\[)\baged?\s+(\d{1,3})\b/gi, age)
      .replace(/\bi\s?['’]?\s?a?m\s+(\d{1,3})\b(?!\s*(?:weeks?|months?|days?))/gi, age)
  );
}

const NAME_CUES =
  /(?<!\p{L})(?:(?:je )?[ms]\s?['’]?\s?app?ell?[ée]e?|nomm[ée]e?|appel[ée]e|(?:mon|son|le|votre) (?:pr[ée])?nom(?: de famille)?(?: est)?|(?:my|his|her) (?:first |last )?name(?: is|['’]s)?|called|named)(?!\p{L})[\s.,:;=«»"“”'’()-]*/giu;
// After a title a comma ends the name: "chez le docteur, vertiges depuis hier".
const TITLE_CUES =
  /(?<!\p{L})(?:(?:monsieur|madame|mme|mr|mrs|ms)(?: (?:la|le|the)(?!\p{L}))?|dr|docteur|doctor|pr|ma[iî]tre)(?!\p{L})[\s.:«"“'()-]*/giu;
const PLACE_CUES =
  /(?<!\p{L})(?:quartier|village|rue|avenue|carrefour|j\s?['’]?\s?habite(?: [àa]| au| en)?|je vis(?: [àa]| au| en)?|i live (?:in|at|near)|neighbou?rhood of|street)(?!\p{L})\s*:?/giu;

/** Removes up to three words after a cue such as "Dr", until an everyday word or a punctuation mark. */
function afterCue(text: string, cue: RegExp, label: string, plain: (w: string) => boolean): string {
  let out = '';
  let from = 0;
  for (const m of text.matchAll(cue)) {
    const start = m.index + m[0].length;
    if (m.index < from) continue;
    let end = start;
    for (let n = 0; n < 3; n += 1) {
      const next = /^\s*([\p{L}\p{M}'’-]+)/u.exec(text.slice(end));
      if (!next || plain(next[1]!)) break;
      end += next[0].length;
    }
    if (end === start) continue;
    out += `${text.slice(from, start).trimEnd()} ${label}`;
    from = end;
  }
  return out + text.slice(from);
}

/** Removes a known value whatever its case, accents and punctuation: compares the words one after the other. */
function withoutValue(text: string, value: string[]): string {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].flatMap((m) =>
    fold(m[0])
      .split(' ')
      .filter(Boolean)
      .map((w) => ({
        w: text[m.index - 1] === '[' ? '' : w,
        start: m.index,
        end: m.index + m[0].length,
      })),
  );
  let out = '';
  let from = 0;
  for (let i = 0; i + value.length <= words.length; i += 1) {
    if (words[i]!.start < from || !value.every((v, k) => words[i + k]!.w === v)) continue;
    out += `${text.slice(from, words[i]!.start)}[name]`;
    from = words[i + value.length - 1]!.end;
  }
  return out + text.slice(from);
}

const PLACEHOLDER = /\[(?:name|place|date|number|id|contact|link|age [^\]]*)\]/g;
const PARTS = /(\[(?:name|place|date|number|id|contact|link|age [^\]]*)\])/;
const split = (folded: string) => folded.split(/[ .,°]+/).filter(Boolean);

/**
 * The text without identifiers. `allowed`: words of the approved passages, which are not names.
 * Throws if a known identifier is still there: the caller then sends nothing.
 */
export function deidentify(text: string, identifiers: readonly string[], allowed = ''): string {
  // Full values first ("Centre de Santé de Nkolbikon"), then each word of a person's name or a place.
  const full = new Set<string>();
  const single = new Set<string>();
  const phones: string[] = [];
  for (const value of identifiers) {
    const words = split(fold(value));
    const f = words.join(' ');
    if (f.length < 2) continue;
    full.add(f);
    const digits = value.replace(/\D/g, '');
    if (digits.length >= 8) phones.push(digits.slice(-8));
    for (const w of words) if (w.length >= 2 && !PLAIN.has(w) && !GENERIC.has(w)) single.add(w);
  }
  const allowedWords = new Set(
    (allowed.match(WORD) ?? []).filter((w) => w === w.toLowerCase()).map(fold),
  );
  const plain = (w: string) => {
    const parts = split(fold(w));
    return parts.length > 0 && parts.every((p) => PLAIN.has(p) || allowedWords.has(p));
  };

  let out = patterns(tidy(text));
  for (const f of [...full].sort((a, b) => b.length - a.length)) out = withoutValue(out, split(f));
  out = afterCue(out, NAME_CUES, '[name]', plain);
  out = afterCue(out, TITLE_CUES, '[name]', plain);
  out = afterCue(out, PLACE_CUES, '[place]', plain);
  out = out
    .split(PARTS)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(WORD, (w) => {
            if (!/\p{L}/u.test(w)) return w;
            // Another script (Arabic, for example) cannot be checked.
            if (/[^\p{Script=Latin}\p{M}'’-]/u.test(w)) return '[name]';
            const parts = split(fold(w));
            if (parts.some((p) => single.has(p))) return '[name]';
            if (parts.some((p) => TOWN_SET.has(p))) return '[place]';
            return /^['’-]*\p{Lu}|['’-]\p{Lu}/u.test(w) && !plain(w) ? '[name]' : w;
          }),
    )
    .join('')
    .replace(/(\[name\])(?:[\s-]+\[name\])+/g, '$1');

  const rest = out.replace(PLACEHOLDER, ' ; ');
  const left = split(fold(rest));
  const line = ` ${left.join(' ')} `;
  const digits = rest.replace(/\D/g, '');
  if (
    [...full].some((f) => line.includes(` ${f} `)) ||
    left.some((w) => single.has(w)) ||
    phones.some((p) => digits.includes(p))
  )
    throw new Error('IDENTIFIER_LEFT');
  return out;
}

/** True when removing identifiers would change the text at all. */
export function wouldChange(text: string, identifiers: readonly string[], allowed = ''): boolean {
  try {
    return deidentify(text, identifiers, allowed) !== text.normalize('NFKC');
  } catch {
    return true;
  }
}
