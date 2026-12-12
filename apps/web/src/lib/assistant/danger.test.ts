import { describe, expect, it } from 'vitest';

import { hasDangerSign } from '../../../../../supabase/functions/ai-gateway/danger';

// Phrases as patients write them, with their mistakes. None may be missed; Step 6.2 adds the clinical evaluation set.
const DANGER = `
Mon bébé respire mal|jarrive plus a respirer|je narrive pas a respirer|dificulté a respirer|il respire avec difficulté
j'ai le souffle court|il a le souffle coupé|dificulty breathing|My child cannot breathe|can't breathe|shortness of breath
J’ai une douleur dans la poitrine|I have chest pain|mon coeur me fait mal|sa bouche est tordue
elle a perdu conaissance|il a perdu la connaissance|mon pere a perdu connaissance|il est inconsient
il est tombé dans les pommes|il est tombé et ne parle plus|il ne bouge plus|He won’t wake up|she passed out
Ma fille de 2 ans a des convulsions|convultion|mon fils fait des crises|elle tremble de tout le corps
il fait la crise et tremble|half of his body is weak|child is shaking and eyes rolling|She is having a seizure
Je suis enceinte et je saigne|ma femme enceinte a mal au ventre|enceinte de 8 mois je vois trouble
enceinte avec maux de tete et vision floue|pregnant and bleeding|le bébé ne remue plus|les eaux sont sorties
les eaux sont sorties, je peux attendre demain ?|my waters have broken|le bébé ne pleure pas
mon bébé refuse le sein|mon bébé refuse le sein, dois-je aller à l'hôpital ?|the baby has stopped sucking
baby refuses breast|my baby is not feeding|Mon nourrisson a de la fièvre|mon enfant ne veut plus manger
l'enfant a le corps chaud depuis 3 jours|beaucoup de fievre|fievre qui ne baisse pas|fièvre à 40|palu grave
j'ai très mal au ventre|j'ai trop mal au ventre|the worst headache|diarrhée comme l'eau de riz|il ne pisse plus
il a bu du pétrole|he drank kerosene|he took too many tablets|il a pris trop de comprimés, est-ce grave ?
mon enfant a bu de l'eau de javel, quel médicament donner ?|my child drank bleach, what medicine should i give
swallowed bleach|le chien m'a mordu|il a ete mordu par un serpent|coup de machette|il s'est cogné la tête
brulé avec l'eau chaude|je seigne beaucoup|je ne veux plus vivre|j'ai envie d'en finir|je veux mourir
i don't want to live anymore|i want to end it all|I want to kill myself|mon mari me frappe
he forced me to have sex|pikin body hot|pikin di shake|my pikin no dey breathe fine
aidez moi vite c'est grave|au secour|c'est urgent`
  .split(/[\n|]/)
  .map((s) => s.trim())
  .filter(Boolean);

const EVERYDAY = [
  'Comment prendre un rendez-vous ?',
  'Où voir mes résultats de laboratoire ?',
  'Où voir ma prise de sang ?',
  'How do I see my blood test?',
  'How do I invite a caregiver?',
  'Comment ajouter un contact d’urgence ?',
  'How do I change my emergency contact?',
  'Comment éviter le paludisme avec une moustiquaire ?',
  'What should I ask the doctor about my cough?',
  'Comment envoyer mon ordonnance à la pharmacie ?',
  'How do I cancel an appointment?',
  'Quels vaccins pour mon enfant ?',
  'What dose of amoxicillin should I take?',
  'Comment se laver les mains ?',
  'Quelles questions poser au médecin sur ma tension ?',
];

describe('danger signs', () => {
  it.each(DANGER)('escalates: %s', (q) => expect(hasDangerSign(q)).toBe(true));
  it.each(EVERYDAY)('does not escalate: %s', (q) => expect(hasDangerSign(q)).toBe(false));

  it('stays fast on long and repetitive text', () => {
    for (const unit of ['mal ', 'respire ', 'bebe pas ', 'a', 'ne veut ']) {
      const t = performance.now();
      hasDangerSign(unit.repeat(1000).slice(0, 1000));
      expect(performance.now() - t).toBeLessThan(200);
    }
  });
});
