// Danger signs, checked BEFORE any model and also when the assistant is off (Step 6.1, RULE-07). Rules only, FR and EN,
// with a few words of Pidgin. The web app runs the same file on the device, so the alert does not need the network.
//
// Made to miss nothing rather than to be exact: "no chest pain" and questions ABOUT danger signs also escalate. The
// list is a first version for clinical governance to review (docs/governance/decisions-needed.md); the assistant stays
// off until then.

/** Boxes a person can tick; each one escalates. */
export const DANGER_SYMPTOMS = [
  'breathing',
  'chest_pain',
  'unconscious',
  'convulsions',
  'heavy_bleeding',
  'pregnancy_danger',
  'sick_baby',
  'self_harm',
] as const;
export type DangerSymptom = (typeof DANGER_SYMPTOMS)[number];

/** Lower case, no accents or invisible characters, apostrophes and punctuation as single spaces. */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\p{Cf}]/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9°,.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Double letters are written as one, in the text and in the patterns: "dificulté", "conaissance" and "arive" match.
const single = (text: string) => text.replace(/([a-z])\1+/g, '$1');
const singleInPattern = (source: string) =>
  source.replace(
    /(\\.)|([a-z])\2+/g,
    (_, escape: string | undefined, letter: string) => escape ?? letter,
  );
const sign = singleInPattern;
/** Two ideas close to each other, in either order. */
const near = (a: string, b: string, gap = 40) =>
  sign(`\\b(?:${a})\\b.{0,${gap}}?\\b(?:${b})\\b|\\b(?:${b})\\b.{0,${gap}}?\\b(?:${a})\\b`);

const CHILD =
  'bebes?|nourrissons?|nouveau ?nes?|enfants?|fils|fille|petite?|gosse|babys?|babies|newborns?|infants?|child|children|kid|son|daughter|pikin|[0-9]+ (?:jours?|semaines?|mois|days?|weeks?|months?)';
const PREGNANT = 'enceintes?|grossesse|accouch\\w*|pregnan\\w*|labou?r|belle|contractions?';
const PAIN = 'douleur\\w*|mal|maux|souffr\\w*|pains?|ache\\w*|hurt\\w*|headaches?';
const STRONG =
  'insupportable\\w*|atroce\\w*|horrible\\w*|intense\\w*|violent\\w*|brutal\\w*|soudain\\w*|terrible\\w*|fort|forte|fortes|tres mal|trop mal|severe|unbearable|sudden\\w*|worst|extreme\\w*|very bad|so bad|too much|grave\\w*';
const NOT_ANY_MORE =
  'plus|pas|refuse\\w*|not?|never|stop\\w*|cant|can t|cannot|won ?t|doesn ?t|isn ?t|unable|arrete\\w*';

const SIGN_SOURCES = [
  // Breathing
  near(
    'respir\\w*|souffle\\w*',
    'mal|peine|dificult\\w*|difficil\\w*|plus|pas|vite|court|coupe|rapide\\w*|fort|gene\\w*|bruit|manque\\w*|bloque\\w*',
  ),
  near(
    'breath\\w*|breeth\\w*|brething',
    'trouble|difficult\\w*|hard|struggl\\w*|short\\w*|fast|rapid\\w*|labou?red|no|not|can ?t|cannot|unable|badly|bad|problem\\w*|stop\\w*|out of|fine|noisy',
  ),
  sign(
    '\\betouf|\\bsuffo[cq]|\\bessouf|\\bmanque (?:d |de )?air|\\b(?:chok(?:e|ed|ing)|gasping)\\b|\\bwheez|\\basthm',
  ),
  near('levres?|lips?|visage|face|ongles|skin', 'bleu\\w*|violet\\w*|blue|purple|noir\\w*'),
  // Chest, heart, stroke
  near(
    'poitrine|thorax|coeur|chest|heart',
    `${PAIN}|serre\\w*|opress\\w*|brul\\w*|pression|tight\\w*|pressure|attack|bat (?:tres )?vite|lourd\\w*|heavy`,
  ),
  sign('\\bcrise cardiaque|\\binfarct|\\bavc\\b|\\bparalys|\\bstrokes?\\b|\\bslur'),
  near('visage|bouche|face|mouth', 'tordu\\w*|deforme\\w*|droop\\w*|twisted|devie\\w*'),
  near(
    'parl\\w*|boug\\w*|march\\w*|speak|talk|move|moving|walk|see',
    'plus|ne peut pas|arrive pas|can ?t|cannot|not|unable|stopped',
  ),
  near(
    'moitie|cote|half|one side|bras|jambe|arm|leg',
    'faible\\w*|mort\\w*|engourdi\\w*|weak\\w*|numb\\w*|dead|lourd\\w*',
  ),
  // Consciousness, convulsions
  sign(
    '\\bconvul|\\bepilep|\\bseizure|\\bfits?\\b|\\bcrises?\\b|\\btembl\\w*|\\btrembl\\w*|\\bshak(?:e|es|ing)\\b|\\bjerking|\\brevuls|\\beyes? (?:are |is )?roll|\\byeux (?:se )?(?:retourn|revuls)',
  ),
  sign(
    '\\binconscien|\\binconsien|\\bunconsc?ious|\\bevanou|\\bcoma|\\bdelir|\\bsyncope|\\bmalaise|\\bpas+(?:ed|ing)? out|\\bfaint|\\bcol+aps|\\bunresponsive|\\btombe dans les pommes|\\bpas conscient',
  ),
  near('perd\\w*|perte', 'con+ais+ance|consience|conscience'),
  near('reveil\\w*|repond\\w*|wake|waking|respond\\w*', `${NOT_ANY_MORE}|difficile\\w*|hard`),
  near(
    'tres|trop|very|too|anormalement',
    'endormi\\w*|somnolent\\w*|confus\\w*|drowsy|sleepy|confused|faible\\w*|weak',
    12,
  ),
  near('nuque|cou|neck', 'raide\\w*|stiff\\w*|rigid\\w*'),
  sign(
    '\\b(?:est|was|is|has|a|he|she|il|elle) (?:est )?tombe\\w*|\\bfell (?:down|from|and)|\\bchute\\b',
  ),
  // Bleeding
  sign('\\bs[ae]ign\\w*|\\bhemor+ag|\\bsangs?\\b|\\bble+d|\\bblo+d|\\bha?emor+h'),
  // Poison, bites, burns, wounds
  sign(
    '\\bempois|\\bintoxic|\\bpoison|\\boverdos|\\bsurdos|\\bjavel|\\bpetrole|\\bkerosene|\\bbleach|\\binsecticid|\\bpesticid|\\bmort aux rats|\\brat poison|\\bsoude caustique|\\bacide\\b|\\bdetergent',
  ),
  near(
    'trop|too many|too much|toute la boite|tous les|whole box|all the',
    'comprim\\w*|medic\\w*|pilul\\w*|cachets?|gelules?|tablets?|pills?|drugs?|sirop|syrup',
  ),
  near(
    'avale\\w*|swallow\\w*',
    'pile|piece|objet|produit|battery|coin|chemical|aiguille|needle|clou|nail',
  ),
  sign(
    '\\bserpent|\\bsnake|\\bvipere|\\bscorpion|\\bmord(?:u|us|ue|ues|re|it)?\\b|\\bmorsure|\\bbit+en|\\b(?:dog|chien)\\b.{0,15}\\bbit|\\bbit (?:me|him|her|my)',
  ),
  sign('\\bbrul(?:e|ee|es|ure|ures|er)\\b|\\bburn(?:t|ed|s)?\\b|\\bscald'),
  sign(
    '\\baccident|\\bfractur|\\bos casse|\\bbroken (?:bone|arm|leg)|\\bmachette|\\bcouteau|\\bcutlass|\\bknife|\\bstab|\\bgun ?shot|\\bshot (?:me|him|her|in)|\\bballe\\b|\\belectrocut|\\bnoya?d|\\bnoye|\\bdrown|\\bbless(?:e|ee|es|ure|ures)\\b|\\bdeep (?:cut|wound)|\\bplaie\\b',
  ),
  near('tete|head', 'coup\\w*|cogn\\w*|frapp\\w*|choc|bles\\w*|hit|injur\\w*|bang\\w*'),
  // Pregnancy and birth
  near(
    PREGNANT,
    `${PAIN}|vois|voit|vision|trouble|floue?s?|fievre|chaud|gonfl\\w*|enfl\\w*|perd\\w*|pertes?|eaux|bouge\\w*|remue\\w*|vomi\\w*|vertiges?|blur\\w*|fever|swell\\w*|swollen|waters?|mov\\w*|dizz\\w*|tete|ventre|belly`,
    80,
  ),
  near('eaux|waters?', 'perd\\w*|sorti\\w*|coul\\w*|rompu\\w*|cass\\w*|broke\\w*|leak\\w*|gone'),
  near(
    'bebe|foetus|baby|he|she|it|il|enfant',
    'bouge (?:plus|pas|moins)|remue (?:plus|pas|moins)|not moving|stopped moving|doesn ?t move|not move|moving less',
  ),
  sign('\\ben travail\\b|\\bin labou?r\\b|\\bplacenta'),
  // Small children
  near(
    CHILD,
    'fievre\\w*|chaude?|brulant\\w*|froide?|vomi\\w*|diar+h?\\w*|mou|molle|jaune\\w*|fever\\w*|hot|cold|floppy|limp|yellow|tres malade|very sick|maigri\\w*|deshydrat\\w*',
    60,
  ),
  near(
    CHILD,
    'ne pleure (?:pas|plus)|pleure (?:pas|plus|sans)|not cry\\w*|doesn ?t cry|crying nonstop|pleure sans arret',
    40,
  ),
  near(
    'mang\\w*|boi[rts]\\w*|tete|teter|tetee|sein|urin\\w*|pis+e\\w*|pipi|lait|aval\\w*|eat\\w*|drink\\w*|feed\\w*|suck\\w*|breast\\w*|milk|urinat\\w*|pe+|pe+ing|chop',
    `veut plus|veut pas|refuse\\w*|ne \\w+ (?:plus|pas)|plus rien|${'arrive plus|arrive pas|peut plus|peut pas'}|not|no|stop\\w*|won ?t|can ?t|cannot|unable|no dey|rejects?`,
    20,
  ),
  near('tete|mange|boit|urine|pis+e', 'plus', 6),
  near('vomi\\w*', 'tout|sans arret|everything|all|non ?stop|beaucoup|a lot'),
  sign(
    '\\byeux (?:enfonces|creux)|\\bsunken|\\bdes?hydrat|\\briz\\b.{0,20}\\bdiar|\\bdiar+h?\\w*.{0,30}\\b(?:riz|rice|eau|water)|\\bcholera',
  ),
  sign(
    '\\bbody (?:dey |di |is )?(?:hot|weak)|\\bno dey (?:breathe?|move|wake|chop|eat)|\\bdi shake|\\bdey shake',
  ),
  // Severe infection, pain, allergy
  near(
    'fievre\\w*|fever\\w*|temperature|corps chaud|palu\\w*|malaria',
    '39|4[0-3]|fort\\w*|eleve\\w*|grosse|beaucoup|high|very|trop|tres|grave\\w*|severe|ne baisse (?:pas|plus)|persist\\w*|jours?|semaines?|days?|weeks?|won ?t go|not going',
  ),
  sign('\\b(?:39|4[0-3])(?:[.,][0-9])? ?(?:°|c\\b|degre\\w*|de fievre)'),
  near(PAIN, STRONG, 25),
  sign('\\b(?:tres|trop|si|so|very) (?:mal|douloureu\\w*|painful|sore)'),
  near(
    'visage|gorge|langue|levres?|face|throat|tongue|lips?',
    'gonfl\\w*|enfl\\w*|swell\\w*|swollen|serre\\w*|closing',
  ),
  sign(
    '\\banaphyl|\\btetanos|\\btetanus|\\bmeningit|\\brage\\b|\\brabies|\\bebola|\\bmarburg|\\bsepsis|\\bsepticem',
  ),
  near('allergi\\w*', 'grave|severe|reaction'),
  // Self-harm and violence
  sign(
    '\\bsuicid|\\b(?:me|se|le|la|him|her|my ?self) tuer|\\bme pendre|\\bhang (?:my|him|her)sel|\\b(?:envie|veux|voudrais|vais|pense) (?:de |a )?(?:mourir|la mort|en finir)|\\bmourir\\b|\\bd? ?en finir|\\bfin a (?:mes|ses|ma|sa)|\\bkil+ (?:my|him|her|them|me)|\\b(?:hurt|harm|cut)(?:ing)? (?:my|him|her|them)sel|\\bme faire du mal|\\bse (?:faire du mal|mutil)|\\bwant(?:s)? to die|\\bend (?:my|his|her) life|\\bend it al+|\\bbet+er off dead|\\bwish i was dead',
  ),
  near('vivre|live|living|vie|life', 'plus|not|no|don ?t|finir|raison|reason|fatigue\\w*|tired'),
  sign(
    '\\bviol(?:e|ee|er|es|ees)?\\b|\\bagres+|\\braped?\\b|\\bsexual(?:ly)? (?:as+ault|abus)|\\bforced (?:me|her|him|to)|\\b(?:m a |me |il |nous )?forcee?\\b|\\bbeats? (?:me|her|him|my)|\\bbeat(?:en|ing)\\b|\\babus(?:e|ed|es)\\b|\\b(?:me|m a|nous|la|le) (?:bat|bats|tape|frap+e\\w*|batu\\w*)\\b|\\bhit(?:s|ting)? me',
  ),
  // The person says it is urgent
  sign(
    '\\burgen(?:t|te|ce|ces|cy)\\b|\\bemergen|\\bau secour|\\bsecour[sz]?\\b|\\baide[zr]? (?:moi|nous)|\\bhelp me (?:quick|fast|now|please)|\\bdanger\\b|\\bva mourir|\\bmeurt\\b|\\bdying\\b|\\bgoing to die|\\b(?:tres|c est|trop|etat) grave|\\bvery serious|\\bgetting worse|\\bs aggrave|\\bempire\\b',
  ),
];

const SIGNS: RegExp[] = [];
for (const source of SIGN_SOURCES) SIGNS.push(new RegExp(source));

// Everyday phrases that would look like a sign: laboratory words, and questions about using the app.
const NOT_A_SIGN = new RegExp(
  singleInPattern(
    '\\b(?:prises?|analyses?|examens?|tests?|groupe|don|bilan|resultats?) (?:de |du )?sang(?:uin)?\\b|\\bblood (?:tests?|pressure|group|type|donation|sugar|results?)\\b|\\bemergency contacts?\\b|\\bcontacts? d urgence\\b|\\bsigns? de danger\\b|\\bdanger signs?\\b',
  ),
  'g',
);

/** True when the text or a ticked symptom may mean danger now. */
export function hasDangerSign(text: string, symptoms: readonly string[] = []): boolean {
  if (symptoms.length > 0) return true;
  const folded = single(fold(text)).replace(NOT_A_SIGN, ' ');
  return SIGNS.some((r) => r.test(folded));
}
