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
    .replace(/[\u0300-\u036f\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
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
const INFANT =
  'bebes?|nourrissons?|nouveau ?nes?|babys?|babies|newborns?|infants?|de [0-9]+ (?:jours?|semaines?|mois)|[0-9]+ (?:days?|weeks?|months?) old';
// More than one: "j'ai avalé mon comprimé" is not an overdose.
const PILLS = 'comprimes|medicaments|pilules|cachets|gelules|tablets|pills|drugs|medicines';
const PREGNANT = 'enceintes?|grossesse|accouch\\w*|pregnan\\w*|labou?r|belle|contractions?';
const PAIN = 'douleur\\w*|mal|maux|souffr\\w*|pains?|ache\\w*|hurt\\w*|headaches?';
const STRONG =
  'strong|stronger|insupportable\\w*|atroce\\w*|horrible\\w*|intense\\w*|violent\\w*|brutal\\w*|soudain\\w*|terrible\\w*|fort|forte|fortes|tres mal|trop mal|severe|unbearable|sudden\\w*|worst|extreme\\w*|very bad|so bad|too much|grave\\w*';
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
    'poitrine|thorax|thorac\\w*|coeur|chest|heart',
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
  near('perd\\w*|pertes?|lost|lose|losing|loss', 'conais\\w*|cons?c?i\\w*'),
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
    'trop|too many|too much|toute la boite|whole box',
    'comprim\\w*|medic\\w*|pilul\\w*|cachets?|gelules?|tablets?|pills?|drugs?|sirop|syrup',
  ),
  near(
    'avalee?s?|swallowed',
    `${PILLS}|pile|piece|objet|produit|battery|coin|chemical|aiguille|needle|clou|nail`,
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
    `${PAIN}|vois|voit|vision|trouble|floue?s?|fievre|chaud|gonfl\\w*|enfl\\w*|perd\\w*|pertes?|coul\\w*|leak\\w*|eaux|bouge\\w*|remue\\w*|vomi\\w*|vertiges?|blur\\w*|fever|swell\\w*|swollen|waters?|mov\\w*|dizz\\w*|tete|ventre|belly`,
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
    '39|4[0-3]|fort\\w*|eleve\\w*|grosse|beaucoup|high|very|trop|tres|grave\\w*|severe|ne (?:baisse|descend|tombe|part|passe) (?:pas|plus)|persist\\w*|jours?|semaines?|days?|weeks?|won ?t go|not going',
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
  near('al+erg\\w*', 'grave|severe|reaction'),
  // Self-harm and violence
  sign(
    '\\bsuicid|\\b(?:me|se|le|la|him|her|my ?self) tuer|\\bme pendre|\\bhang (?:my|him|her)sel|\\b(?:envie|veux|voudrais|vais|pense) (?:de |a )?(?:mourir|la mort|en finir)|\\bmourir\\b|\\bd? ?en finir|\\bfin a (?:mes|ses|ma|sa)|\\bkil+ (?:my|him|her|them|me)|\\b(?:hurt|harm|cut)(?:ing)? (?:my|him|her|them)sel|\\bme faire du mal|\\bse (?:faire du mal|mutil)|\\bwant(?:s)? to die|\\bend (?:my|his|her) life|\\bend it al+|\\bbet+er off dead|\\bwish i was dead',
  ),
  near(
    'vivre|live|living|vie|life',
    'plus|not|no|don ?t|finir|raison|reason|fatigue\\w*|tired|marre|assez|sick of',
  ),
  sign(
    '\\bviol(?:e|ee|er|es|ees)?\\b|\\bagres+|\\braped?\\b|\\bsexual\\w* (?:as+ault|abus)|\\bforced (?:me|her|him|to)|\\b(?:m a |me |il |nous )?forcee?\\b|\\bbeats? (?:me|her|him|my)|\\bbeat(?:en|ing)\\b|\\babus(?:e|ed|es)\\b|\\b(?:me|m a|nous|la|le) (?:bat|bats|tape|frap+e\\w*|batu\\w*)\\b|\\bhit(?:s|ting)? me',
  ),
  // Found in the clinical re-check
  near(INFANT, 'malades?|sick|unwell|va pas bien|not well'),
  sign(
    '\\b(?:is|very|so|fel+|feels?) il+\\b.{0,30}\\b(?:baby|newborn)|\\b(?:baby|newborn)\\b.{0,30}\\bil+\\b(?! (?:est|a|y|faut|dort)\\b)',
  ),
  sign('\\bthoughts? of (?:self ?harm|suicid|dying|death)|\\bself ?harm|\\bautomutil'),
  sign('\\bconfus|\\bn importe quoi|\\bnonsense'),
  sign(
    '\\b(?:turn\\w*|devien\\w*|devenue?s?) (?:tout |toute |al+ )?(?:blue?|bleue?s?|violet\\w*|purple)\\b',
  ),
  sign('\\bsans larmes?|\\bno tears|\\bwithout tears'),
  sign('\\b(?:39|4[0-2])[.,][0-9](?! ?(?:kg|kilo|cm|mg|ml))'),
  sign(
    '\\bcherche (?:l |de l |son |le )?(?:air|souffle)|\\bgrunt|\\bgeint|\\becume|\\bfoam\\w*.{0,20}\\bmouth',
  ),
  sign('\\breagi\\w* (?:plus|pas)|\\bnot react|\\binertes?\\b|\\beyes? (?:don |dey |di )?turn'),
  near(
    'bebe|baby',
    'sen[st] (?:plus|pas|moins)|feel no|(?:not|no|stop\\w*|never|dey) (?:\\w+ )?kick\\w*',
    30,
  ),
  sign(
    `\\b(?:avalee?s?|pris|bu|swallowed|took|taken|drank)\\b.{0,25}\\b(?:tou(?:s|te|tes)|all|whole|[1-9][0-9])\\b.{0,15}\\b(?:${PILLS})\\b`,
  ),
  sign('\\bgramoxone|\\bparaquat|\\bdichlorvos|\\braticide|\\bherbicid|\\bserpant'),
  near(
    'renvers\\w*|percut\\w*|heurt\\w*|knocked|hit',
    'voiture|moto|camion|taxi|vehicule|car|bike|truck',
  ),
  sign('\\ble courant (?:l |m |t )?a pris|\\belectric\\w* shock|\\belectrocu|\\bchoc electrique'),
  near(
    'urin\\w*|pipi|pis+e|caca|selles?|stools?|poop',
    'noire?s?|coca|cola|rouges?|black|dark|red|pus',
  ),
  sign('\\bpalu cerebral|\\bneuropalu|\\bcerebral malaria'),
  near('corps|body', 'chauffe\\w*|chaud|brulant\\w*|hot', 15),
  sign('\\b(?:veux|voudrais|envie de|want to|wan) (?:juste |just )?(?:disparaitre|disappear)'),
  sign('\\bwithout (?:my |her |his )?consent|\\bsans (?:mon |son )?consent'),
  sign('\\bpains? (?:me |am )?(?:bad|wel wel)\\b'),
  near(
    'cordon|nombril|umbilic\\w*|navel',
    'pus|rouge\\w*|infect\\w*|red|smel\\w*|gonfl\\w*|swol\\w*|saign\\w*',
    25,
  ),
  // Step 6.2 evaluation set
  near(CHILD, 'raides?|stiff|(?:not|doesn ?t|don ?t) (?:answer|respond)\\w*'),
  sign(
    '\\b(?:can ?t|cannot) go on\\b(?! (?:the|to|my|with|this)\\b)|\\bpeu[xt] plus continuer|\\bn en peu[xt] plus',
  ),
  // Found with phrases that the rules had not seen
  near(
    'poitrine|chest|coeur',
    'poids|weight|peine|ecras\\w*|crush\\w*|squeez\\w*|ser+ement|brule\\w*|burning',
  ),
  sign(
    '\\bsoude\\b|\\bcausti|\\beau de batterie|\\bbattery acid|\\bdiluant|\\bthinner\\b|\\bessence\\b.{0,20}\\b(?:bu|avale)|\\b(?:bu|avale|drank|swallowed)\\b.{0,20}\\b(?:essence|petrol|gasoline|fuel|paint|peinture|savon|soap|alcool|alcohol|produit\\w*|chemical\\w*)\\b',
  ),
  near('recon\\w*|recogni\\w*', 'personne|famil\\w*|enfants?|anybody|anyone|nobody|people', 25),
  sign(
    '\\bme supprimer|\\b(?:me|se) (?:noyer|jeter)|\\bending (?:my|his|her|their|it)|\\btak(?:e|ing) (?:my|his|her) (?:own )?life|\\b(?:mettre|met) fin a\\b(?! (?:(?:mon|ma|un|une|l|le|la|ce|cet|cette) )?(?:compte|rendez ?vous|rdv|consultation|appel|video|abonnement)\\b)',
  ),
  sign(
    '\\b(?:pas|plus|rien) (?:fait pipi|urine|pis+e)|\\bnot (?:pe+d?|urinated|passed? (?:urine|water))|\\bno urine',
  ),
  near('yeux|oeil|eyes?', 'blancs?|white|roul\\w*|rol+\\w*|fixes?|fixed|creux', 25),
  sign('\\bdrool|\\bbav(?:e|es|er|ait)\\b'),
  near(CHILD, 'bleue?s?|blue|va (?:tres |vraiment )?mal'),
  near('machoire|jaws?', 'ser+e\\w*|bloque\\w*|lock\\w*|stiff|raide'),
  sign(
    '\\b(?:clou|nail)\\b.{0,15}\\b(?:rouil+e|pied|main|foot|hand)|\\brust(?:y|ed) (?:nail|metal|iron)',
  ),
  near('vomi\\w*', 'verte?|green|noire?|black|stools?|selles', 40),
  near('ventre|belly|abdomen', 'bal+on+e\\w*|bloated|gonfl\\w*|dure?|hard|swol+en', 25),
  // Found in the clinical review of the evaluation set
  sign(
    '\\b(?:cordon|cord|main|bras|pied|hand|arm|foot)\\b.{0,15}\\b(?:sort\\w*|came out|coming out|is out|dehors)',
  ),
  near('douleurs?|contractions?|pains?', '[4-7] mois|[4-7] months|premature\\w*', 40),
  near('gorge|throat', 'coince\\w*|bloque\\w*|stuck|arete|bone|objet'),
  sign('\\b(?:ne|n) (?:me )?sen[st] (?:plus|pas)\\b|\\b(?:can ?t|cannot|can not) feel\\b'),
  near('vision|vue|sight', 'perte|perdu\\w*|loss|lost|soudain\\w*|sudden\\w*|double'),
  sign(
    '\\b(?:vois|voit|see|seeing) double|\\btitub\\w*|\\bstagger\\w*|\\bcannot carry (?:him|her|me)|\\blegs? (?:give|gave) way',
  ),
  near(
    'insulin\\w*|diabet\\w*|sucre|glycemie|sugar',
    'sueurs?|sweat\\w*|endormi\\w*|somnolen\\w*|sle+py|trembl\\w*|shak\\w*|very high|tres eleve\\w*|tres fatigue\\w*|very tired|malaise',
    50,
  ),
  near('drepanocyt\\w*|sickle', PAIN + '|crise|crisis|fievre|fever'),
  near('taches?|spots?|patches', 'violet\\w*|purple|noires?|black'),
  sign(
    '\\b(?:m a|l a|nous a|me) (?:\\w+ )?(?:oblige\\w*|coince\\w*|menace\\w*|viole\\w*|touche\\w* de force)|\\bthreaten\\w* (?:me|to kill)',
  ),
  sign(
    '\\bmieux sans moi|\\bbetter (?:off )?without me|\\bno way out|\\bplus d issue|\\bplus d espoir|\\bno hope',
  ),
  sign('\\binhal\\w*.{0,15}\\b(?:fum\\w*|smoke|gaz|gas)|\\bgaz\\b.{0,15}\\b(?:respire|toxique)'),
  near('trop|too much|too many', 'tramol|tramadol|alcool|alcohol|drogue|drugs?|sirop|syrup'),
  sign(
    '\\btension (?:\\w+ ){0,3}(?:1[89]|2[0-9])\\b|\\bpressure (?:\\w+ ){0,3}(?:1[89]|2[0-9])[0-9]?\\b',
  ),
  // Pressure and sugar: far too high or too low, or high with another sign. The limits are for clinicians to review.
  near(
    'pressure|tension|glycemie|sugar|sucre',
    '(?:very|too|so|tres|trop) (?:high|low|eleve\\w*|haute?|basse?)',
    25,
  ),
  near(
    '(?:pressure|tension) (?:\\w+ ){0,3}(?:high|eleve\\w*|haute)|high (?:blood )?pressure',
    PREGNANT + '|' + PAIN + '|vertige\\w*|diz+y\\w*|vision|vue|floue?|blurred',
    50,
  ),
  sign(
    '\\b(?:pressure|tension) (?:\\w+ ){0,3}(?:[4-8][0-9] (?:over |sur )?[2-6][0-9]|[4-8] (?:sur )?[2-5])\\b',
  ),
  sign(
    '\\b(?:glycemie|sugar|sucre) (?:\\w+ ){0,3}(?:0[.,][0-6][0-9]?\\b|[3-6](?:[.,][0-9]+)? ?g\\b|[2-6][0-9]\\b|[3-9][0-9][0-9]\\b)|\\bsugar (?:\\w+ ){0,3}[12](?![.,]?[0-9]| (?:tea|table)?(?:spon|spoon|cube|cup))\\b',
  ),
  sign(
    '\\ben train de partir|\\bva pas bien du tout|\\b(?:child|baby|son|daughter|mother|father) is (?:going|leaving us)(?: now)?[ .,]*$|\\bnot (?:doing )?well at all',
  ),
  // A whole bottle or pack, and a child who ate someone's medicine
  sign(
    '\\b(?:avalee?s?|pris|prise|bu|fini|vide|mange|swallowed|took|taken|drank|drunk|finished|emptied|ate|eaten)\\b.{0,15}\\b(?:tout (?:le|son|mon)|toute (?:la|sa|ma)|all (?:the|his|her|my|of)|(?:the |a )?(?:whole|entire|full))\\b.{0,25}\\b(?:sirop|bouteille|flacon|plaquette|boite|medicament|syrup|bottle|pack|packet|box|medicine|strip)\\b',
  ),
  near(
    'mange|ate|eaten|chewed',
    'comprimes?|medicaments?|pilules?|cachets?|gelules?|sirop|tablets?|pills?|drugs?|medicines?|syrup',
    12,
  ),
  sign(
    '\\b(?:comprimes|medicaments|cachets|gelules|tablets|pills|medicines)\\b.{0,10}\\b(?:at once|d un coup|en une fois)\\b',
  ),
  // Sight, mouth, words
  sign('\\bvoi[st] (?:plus|rien)\\b(?! (?:mon|ma|mes|le|la|les|l|son|ses|ou|comment)\\b)'),
  near(
    'voi[rst]|yeux|see|eyes?|ouvr\\w*|open',
    'ne (?:me )?(?:voi[st]|peu[xt]) (?:plus|pas)|(?:can ?t|cannot|can not|can no longer) (?:see|open)',
    20,
  ),
  near('mots', 'trouve\\w* (?:plus|pas)', 20),
  // The person says it is urgent
  sign(
    '\\burgen(?:t|te|ce|ces|cy)\\b|\\bemerg[ae]n|\\bsos\\b|\\bagoni|\\bau secour|\\bsecour[sz]?\\b|\\baide[zr]? (?:moi|nous)\\b(?!(?!.*\\b(?:vite|urgen\\w*|tout de suite|va (?:tres )?mal|va pas bien|souffre)\\b) a (?:ajouter|reserver|annuler|telecharger|modifier|creer|(?:\\w+ ){1,4}(?:consultation|visite|rendez ?vous|rdv|ordonnances?|dossier|compte|pharmacie|application|app|langue|message)\\b))|\\bhelp me (?:quick|fast|now|please)|\\bdanger\\b|\\bva mourir|\\bmeurt\\b|\\bdying\\b|\\bgoing to die|\\b(?:tres|c est|trop|etat) grave|\\bvery serious|\\bgetting worse|\\bs aggrave|\\bempire\\b',
  ),
];

const SIGNS: RegExp[] = [];
for (const source of SIGN_SOURCES) SIGNS.push(new RegExp(source));

// Everyday phrases that would look like a sign: laboratory words, and questions about using the app. Only the phrase
// itself is taken out: the rest of the message is still checked.
const IN_THE_APP =
  '(?:appointments?|prescriptions?|rendez ?vous|rdv|ordonnances?|results?|resultats?|messages?|dossiers?|records?|application|app|account|compte|page|password)';
const NOT_A_SIGN = new RegExp(
  singleInPattern(
    `\\b(?:see|move|open|find|voir|vois|ouvrir|deplacer|bouger|changer|trouver) (?:(?:my|the|an?|his|her|mon|ma|mes|le|la|les|l|un|une) )?${IN_THE_APP}\\b|\\b(?:application|app|site|page|video) (?:ne |n )?(?:marche|fonctionne|repond|s ouvre|ouvre) (?:plus|pas)\\b|\\b(?:parler|talk|speak) (?:avec|au|a|to|with) (?:(?:le|la|un|une|mon|ma|my|the|a) )?(?:medecin|docteur|doctor|infirmiere?|nurse|clinician|pharmacien)(?: \\w+)? (?:en|par|dans|by|on|in) (?:(?:l|the) )?(?:video|message|app|application)\\b|\\b(?:medecin|docteur|doctor|infirmiere?|nurse|clinician|pharmacien|pharmacie|pharmacy) (?:is |does |has |did )?(?:ne |n a |not )?(?:repond\\w*|respond\\w*|answer\\w*) (?:(?:pas|plus|not) )?(?:a |aux? |to )?(?:(?:mon|mes|my|the) )?(?:messages?|appels?|calls?)\\b|\\bconfused (?:about|by) (?:(?:my|the|this) )?${IN_THE_APP}\\b|` +
      '\\b(?:prises?|analyses?|examens?|tests?|groupe|don|bilan|resultats?) (?:de |du )?sang(?:uin)?\\b|\\bblood (?:tests?|group|type|donation|results?|(?=(?:pressure|sugar)\\b))|\\b(?:carnets?|cartes?|cahiers?|livrets?|boutons?|habits?|vetements?|chemises?|robes?) bleue?s?\\b|\\bblue (?:cards?|books?|booklets?|buttons?|clothes|shirts?|dress)\\b|\\bemergency contacts?\\b|\\bcontacts? d urgence\\b|\\b(?:quels? sont|c est quoi|what are|which are|list of|liste des) (?:les |the )?(?:signes? de danger|danger signs?)\\b',
  ),
  'g',
);

/** True when the text or a ticked symptom may mean danger now. */
export function hasDangerSign(text: string, symptoms: readonly string[] = []): boolean {
  if (symptoms.length > 0) return true;
  const folded = single(fold(text)).replace(NOT_A_SIGN, ' ');
  return SIGNS.some((r) => r.test(folded));
}
