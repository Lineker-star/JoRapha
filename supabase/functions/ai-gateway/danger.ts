// Danger signs, checked BEFORE any model and also when the assistant is off (Step 6.1, RULE-07). Rules only, FR and EN.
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

/** Lower case, no accents, apostrophes and punctuation as single spaces. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9°,.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SIGNS: RegExp[] = [
  // Breathing
  /\b(respir\w*|souffl\w*) (tres )?(mal|vite|fort|difficile\w*|plus|rapide\w*)\b/,
  /\b(mal|difficult\w*|peine|arrive pas|n arrive plus|du mal|gene) (a|de|pour)? ?(bien )?respir/,
  /\brespire? (plus|pas)\b|\betouff|\bsuffo[cq]|\bessouffl|\bmanque (d |de )?(air|souffle)|\blevres? (bleu|violet)/,
  /\b(trouble|difficult\w*|hard|struggl\w*|short(ness)?|fast|rapid|labou?red|can ?t|cannot|can not|not|unable to) (in |to |of |be )?breath/,
  /\bbreath\w* (very |too )?(fast|badly|hard|difficult\w*|problem\w*)|\bchok(e|ing)\b|\bgasping|\bout of breath|\bblue lips|\blips? (are |is )?(turning )?blue/,
  // Chest, heart, stroke
  /\b(douleur\w*|mal|serre\w*|oppression|brulure\w*|pression) .{0,20}(poitrine|thorax|thoracique|coeur)\b/,
  /\b(poitrine|coeur) .{0,15}(mal|douleur|serre)/,
  /\b(chest|heart) .{0,12}(pain|hurt\w*|tight\w*|pressure|attack)|\b(pain|pressure|tightness) .{0,15}(chest|heart)\b|\bcrise cardiaque|\binfarctus/,
  /\bavc\b|\bparaly\w+|\bstroke\b|\b(visage|bouche|face|mouth) .{0,15}(tordu\w*|deforme\w*|droop\w*|twisted)|\b(ne )?(peut|arrive) (plus|pas a|pas) (parler|bouger)|\bcan ?(not|t) (speak|move|talk)\b|\bslurred/,
  // Consciousness, convulsions
  /\bconvuls|\bepilep|\bcrises? (de )?(convuls|epilep|nerf)|\bseizure|\bfits?\b|\bconvulsing|\bshaking uncontroll/,
  /\binconscien|\bperd\w* connaissance|\bperdu connaissance|\bperte de connaissance|\bevanoui|\bcoma\b|\b(ne )?se reveille (pas|plus)|\bne repond (pas|plus)|\btres (endormi|somnolent|confus)|\bdelire\b|\braideur (de )?(la )?nuque|\bnuque raide/,
  /\bunconscious|\bpassed out|\bfaint|\bcollaps|\b(won ?t|will not|not|can ?t|cannot|doesn ?t|does not) (wake|waking|respond\w*)|\bunresponsive|\bvery (drowsy|sleepy|confused)|\bstiff neck|\bneck .{0,10}stiff/,
  // Bleeding, trauma, poison, burns, snakes
  /\bsaign\w*|\bhemorrag|\bsang\b|\bbleed|\bblood\b|\bhaemorrh|\bhemorrh/,
  /\bempoison|\bintoxicat|\bavale .{0,30}(produit|javel|petrole|insecticide|pile|medicaments)|\bpoison|\boverdose|\bsurdos|\bswallowed .{0,30}(bleach|kerosene|petrol|battery|pills|poison|chemical)/,
  /\b(morsure|mordu\w*|pique\w*) .{0,20}(serpent|vipere|chien|scorpion)|\bserpent\b|\bsnake|\b(dog|scorpion) (bit|sting|stung)|\bbitten\b/,
  /\bbrulure\w* (grave|etendue)|\bgrave\w* brul|\bsevere(ly)? burn|\bbadly burn|\baccident\b|\bfracture\b|\bos casse|\bbroken bone|\b(coup|blessure\w*) .{0,15}(tete|grave|profond\w*)|\bhead injury|\bdeep (cut|wound)|\bstabbed|\bshot\b|\belectrocut|\bnoy(e|ade)\b|\bdrown/,
  // Pregnancy and birth
  /\b(enceinte|grossesse|accouch\w*|pregnan\w*|labou?r|birth|delivery)\b.{0,80}\b(douleur\w*|mal de tete|maux de tete|vision|voit|floue?s?|fievre|gonfl\w*|perd\w*|pertes?|eaux|ne bouge|bouge (plus|pas)|pain\w*|headache\w*|vision|blurr\w*|fever|swell\w*|swollen|water\w*|not moving|stopped moving|doesn ?t move)/,
  /\b(douleur\w*|maux de tete|mal de tete|vision|fievre|perdu les eaux|pain\w*|headache\w*|fever|swollen|blurr\w*)\b.{0,80}\b(enceinte|grossesse|pregnan\w*)/,
  /\b(bebe|baby|foetus) .{0,20}(ne )?bouge (plus|pas|moins)|\bbaby .{0,25}(not|stopped|isn ?t|doesn ?t) mov|\bwater\w* broke|\bperdu (ses |les |mes )eaux|\ben travail\b|\bin labou?r\b/,
  // Small children
  /\b(bebe|nourrisson|nouveau ?ne\w*|newborn|baby|infant|[0-9]+ (jours?|semaines?|mois|days?|weeks?|months?)( old)?)\b.{0,80}\b(fievre|chaud|froid|vomi\w*|diarr\w*|tete (plus|pas)|mange (plus|pas)|boi[rt]e? (plus|pas)|malade|mou|jaune|fever|hot|cold|vomit\w*|not (eat|drink|feed|suck)\w*|sick|floppy|yellow)/,
  /\b(fievre|diarrhee|vomi\w*|fever|diarrh\w*|vomit\w*)\b.{0,60}\b(bebe|nourrisson|nouveau ?ne\w*|newborn|baby|infant)\b/,
  /\b(enfant|fils|fille|petit|child|son|daughter|he|she|il|elle)\b.{0,40}\b(refuse de (boire|manger|teter)|(ne )?(boit|mange|tete|urine) (plus|pas)|vomit tout|pleure sans larmes|not (drinking|eating|feeding|urinating)|(can ?t|cannot|won ?t|unable to) (drink|eat|feed|breastfeed)|vomits everything|vomiting everything|sunken eyes)/,
  /\byeux (enfonces|creux)|\bsunken eyes|\bdeshydrat|\bdehydrat/,
  // Severe infection, pain, allergy
  /\b(fievre|fever|temperature)\b.{0,30}\b(39|4[0-3])\b|\b(39|4[0-3])([.,][0-9])? ?(°|c\b|degre\w*|degree\w*|de fievre)|\b(tres forte|forte|elevee|grosse|high|very high) (fievre|fever)|\bfievre (tres )?(forte|elevee|persist\w*)|\bfever .{0,20}(days|week)|\bfievre .{0,20}(jours|semaine)/,
  /\b(douleur\w*|mal|maux|pain|ache|headache)\b.{0,25}\b(insupportable\w*|atroce\w*|horrible\w*|intense\w*|violent\w*|brutal\w*|soudain\w*|tres (fort\w*|mal)|severe|unbearable|terrible|sudden|worst|extreme)/,
  /\b(violent\w*|atroce\w*|intense\w*|terrible\w*|forte?s?|severe|unbearable|sudden|extreme|worst) (douleur\w*|mal|maux|pain|headache|stomach)/,
  /\b(visage|gorge|langue|levres?|face|throat|tongue|lips?)\b.{0,20}\b(gonfl\w*|enfl\w*|swell\w*|swollen)|\ballergi\w* (grave|severe)|\banaphyla|\bsevere allerg/,
  /\bcholera\b|\btetanos\b|\btetanus\b|\bmeningit|\brage\b|\brabies\b|\bebola\b|\bsepsis|\bsepticem/,
  // Self-harm and violence
  /\bsuicid|\b(me|se) (tuer|suicider|faire du mal)|\b(envie|veux|voudrais|vais) (de )?(mourir|en finir)|\bplus envie de vivre|\bmettre fin a (mes|ses) jours|\bkill (my|him|her|them)sel|\b(hurt|harm)(ing)? (my|him|her|them)sel|\bwant(s)? to die|\bend (my|his|her) life|\bno reason to live/,
  /\bviol(e|ee|er)?\b|\bviolee?s?\b|\bagress\w*|\braped?\b|\bsexual(ly)? (assault|abuse)\w*|\bbeats me|\bil me (bat|frappe)/,
  // The person says it is urgent
  /\burgen(t|te|ce|ces|cy)\b|\bemergenc|\bau secours|\ben danger|\bin danger|\bva mourir|\best en train de mourir|\bmeurt\b|\bdying\b|\bgoing to die|\btres grave|\bvery serious/,
];

// Everyday words that contain "blood" without any bleeding.
const NOT_BLEEDING =
  /\b(prises?|analyses?|examens?|tests?|groupe|don|bilan) (de |du )?sang(uin)?\b|\bblood (test|pressure|group|type|donation|sugar)s?\b/g;

/** True when the text or a ticked symptom may mean danger now. */
export function hasDangerSign(text: string, symptoms: readonly string[] = []): boolean {
  if (symptoms.length > 0) return true;
  const folded = fold(text).replace(NOT_BLEEDING, ' ');
  return SIGNS.some((r) => r.test(folded));
}
