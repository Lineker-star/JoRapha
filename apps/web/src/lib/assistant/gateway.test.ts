import { describe, expect, it, vi } from 'vitest';

import { deidentify } from '../../../../../supabase/functions/ai-gateway/deidentify';
import {
  ask,
  type AskInput,
  type Begin,
  type Deps,
  type Finish,
  isForbiddenRequest,
  isUnsafeAnswer,
  type ModelRequest,
  parseInput,
} from '../../../../../supabase/functions/ai-gateway/gateway';

// The ai-gateway Edge Function with a mock provider (Step 6.1 acceptance tests). Invented people only.
const IDENTIFIERS = [
  'Ngo Bassong',
  'Marie-Claire',
  '+237699112233',
  'marie.ngo@example.test',
  'Nkolbikon II',
  'JR-7K2M-9QXA-4',
  'Dr Aminatou Bello',
  'Centre de Santé Espoir',
];
const source = {
  asset_id: '00000000-0000-4000-8000-00000000000a',
  code: 'tap-net',
  version: 2,
  title: 'TAP moustiquaire',
  body: 'Texte synthétique : dormez chaque nuit sous une moustiquaire imprégnée.',
};
const policy = {
  version: 1,
  model: 'claude-opus-5-5',
  effort: 'low' as const,
  system_prompt: 'TAP policy',
};
const ok: Begin = {
  status: 'ok',
  call_id: '00000000-0000-4000-8000-0000000000c1',
  age_band: '18 to 49',
  sex: 'female',
  user_id: '00000000-0000-4000-8000-0000000000a1',
  document: null,
};
const input = (over: Partial<AskInput> = {}): AskInput => ({
  task: 'educate',
  locale: 'fr',
  question: 'Comment éviter le paludisme avec une moustiquaire ?',
  symptoms: [],
  documentId: null,
  patientId: null,
  ...over,
});

function setup(
  answer: Record<string, unknown> | null = {
    outcome: 'answer',
    text: 'Dormez sous une moustiquaire.',
    citations: ['S1'],
  },
  over: Partial<Deps> = {},
) {
  const sent: ModelRequest[] = [];
  const logged: Finish[] = [];
  const deps: Deps = {
    now: () => performance.now(),
    begin: () => Promise.resolve(ok),
    context: () => Promise.resolve({ policy, sources: [source], identifiers: IDENTIFIERS }),
    finish: (f) => {
      logged.push(f);
      return Promise.resolve(true);
    },
    logEscalation: () => Promise.resolve('ref'),
    model: (r) => {
      sent.push(r);
      return Promise.resolve({
        model: 'claude-opus-5-5',
        stopReason: answer ? 'end_turn' : 'refusal',
        text: JSON.stringify(answer),
      });
    },
    ...over,
  };
  return { deps, sent, logged };
}

describe('kill switch', () => {
  it('answers "unavailable" in under 100 ms without calling the model', async () => {
    const { deps, sent } = setup(undefined, { begin: () => Promise.resolve({ status: 'off' }) });
    const t = performance.now();
    expect(await ask(input(), deps)).toEqual({ outcome: 'unavailable' });
    expect(performance.now() - t).toBeLessThan(100);
    expect(sent).toHaveLength(0);
  });

  it('throws away an answer when it was switched off during the call, or could not be logged', async () => {
    for (const finish of [() => Promise.resolve(false), () => Promise.reject(new Error('db'))]) {
      const { deps } = setup(undefined, { finish });
      const r = await ask(input(), deps);
      expect(r.outcome).toBe('unavailable');
      expect(r.text).toBeUndefined();
    }
  });

  it('never hides a danger sign, even when off', async () => {
    const begin = vi.fn(() => Promise.resolve<Begin>({ status: 'off' }));
    const { deps, sent } = setup(undefined, {
      begin,
      logEscalation: () => Promise.reject(new Error('db')),
    });
    expect((await ask(input({ question: 'Mon enfant convulse' }), deps)).outcome).toBe('escalate');
    expect((await ask(input({ question: '', symptoms: ['chest_pain'] }), deps)).outcome).toBe(
      'escalate',
    );
    expect(begin).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('tells a person who asked too often', async () => {
    const { deps } = setup(undefined, { begin: () => Promise.resolve({ status: 'limited' }) });
    expect((await ask(input(), deps)).outcome).toBe('limited');
  });
});

describe('de-identification', () => {
  it('sends none of the known identifiers', async () => {
    const { deps, sent } = setup();
    await ask(
      input({
        task: 'prepare_visit',
        question:
          "Bonjour, je m'appelle Marie-Claire NGO BASSONG, née le 12/03/1990, j'ai 34 ans. Mon numéro est 699 11 22 33 ou +237 6 99 11 22 33, " +
          'marie.ngo@example.test, JR-7K2M-9QXA-4. J’habite à Nkolbikon II près de Bertoua. Je vois Dr Aminatou Bello au centre de sante espoir le 4 janvier 2027. ' +
          'Position 4.57721, 13.68459. Comment préparer ma visite ?',
      }),
      deps,
    );
    expect(sent).toHaveLength(1);
    const out = JSON.stringify(sent[0]).toLowerCase();
    for (const leak of [
      'marie',
      'claire',
      'ngo',
      'bassong',
      '699',
      '22 33',
      'example.test',
      '7k2m',
      'nkolbikon',
      'bertoua',
      'aminatou',
      'bello',
      'espoir',
      '1990',
      '2027',
      'janvier',
      '4.577',
      '13.684',
      '34 ans',
      '12/03',
    ])
      expect(out, leak).not.toContain(leak);
    expect(out).toContain('préparer ma visite');
    expect(sent[0]!.messages[0]!.content).toContain('18 to 49');
  });

  it('sends age band and sex only where they are needed, and never who is asking', async () => {
    const { deps, sent } = setup();
    await ask(input(), deps);
    const out = JSON.stringify(sent[0]);
    expect(out).not.toContain('18 to 49');
    expect(out).not.toContain('female');
    expect(out).not.toContain(ok.call_id);
    expect(Object.keys(sent[0]!).sort()).toEqual([
      'inference_geo',
      'max_tokens',
      'messages',
      'model',
      'output_config',
      'system',
    ]);
  });

  it('removes names it does not know, dates, places and long numbers, in both languages', () => {
    const cases: [string, string[]][] = [
      ['Mon voisin Paul Essomba a la fièvre depuis 3 ans', ['Paul', 'Essomba']],
      ['Hadja est malade', ['Hadja']],
      ['my name is ousmanou and I live in garoua', ['ousmanou', 'garoua']],
      ['Born March 5, 1988, ID card 112233445', ['March', '1988', '112233445']],
      ['elle s’appelle fadimatou, quartier ekombitie', ['fadimatou', 'ekombitie']],
      ['CNI AB1234567, BP 456', ['AB1234567', '456']],
      ['MON MARI JEAN ATANGANA', ['JEAN', 'ATANGANA']],
      ['She is a 7-year-old girl, seen on 2026-11-02', ['7', '2026', '11-02']],
    ];
    for (const [text, leaks] of cases)
      for (const leak of leaks) expect(deidentify(text, []), text).not.toContain(leak);
    expect(deidentify('toux depuis 3 ans', [])).toBe('toux depuis 3 ans');
  });

  it.each([
    'ma soeur [Mbarga] et [Essono] toussent la nuit, 677,12,34,56',
    '[essono ma soeur tousse]',
    'ＥＳＳＯＮＯ tousse',
    'es\u00adsono tousse',
    'mbar\u200bga tousse',
    'appelez 677_12_34_56',
    'appelez 677–12–34–56',
    'appelez 677•12•34•56',
    'appelez ٦٧٧١٢٣٤٥٦',
    '[name Mbarga]',
    'mbar\ufe0fga tousse',
  ])('is not fooled by brackets, separators or other characters: %s', (text) => {
    const out = deidentify(text, ['Mbarga Essono', '+237677123456']);
    expect(out.normalize('NFKC').replace(/\p{Cf}/gu, '')).not.toMatch(/mbarga|essono|677|12.34/i);
    expect(out).not.toMatch(/[٠-٩]/);
  });

  it('removes every word of a name after a cue, other scripts and short numbers with a label', () => {
    const cases: [string, string[]][] = [
      ["je m'appelle ngono bella et je tousse", ['ngono', 'bella']],
      ['Dr tchami fotso', ['tchami', 'fotso']],
      ['quartier camp sic', ['camp', 'sic']],
      ['mon nom: ngono', ['ngono']],
      ['Je m appelle :ngono bella', ['ngono', 'bella']],
      ['Śaïdou et Ḥassan toussent', ['aïdou', 'assan']],
      ['اسمي محمد', ['محمد']],
      ['matricule ab1234', ['1234']],
      ['numero de carte 12345', ['12345']],
      ['4,57 13,68', ['4,57', '13,68']],
      ['x.com/tchami', ['tchami']],
      ['ne en 90', ['90']],
      ['34 yrs old', ['34']],
      ['34 y/o', ['34']],
      ['34yo', ['34']],
      ['agée de 34', ['34']],
      ['I am 34', ['34']],
      ['mon nom, ngono', ['ngono']],
      ['mon nom = ngono', ['ngono']],
      ['mon nom est « ngono bella »', ['ngono', 'bella']],
      ['(dr) ngono', ['ngono']],
      ['une femme appelée ngono', ['ngono']],
      ['je mapelle ngono', ['ngono']],
      ['mme la directrice ngono', ['ngono']],
      ['6 - - - 9 - - - 9 - - - 1 - - - 1 - - - 2 - - - 2', ['9']],
      ['mon compte @ngono', ['ngono']],
      ['t.ly/ngono', ['ngono']],
      ['facebook ngono.bella', ['ngono', 'bella']],
    ];
    for (const [text, leaks] of cases)
      for (const leak of leaks) expect(deidentify(text, []), text).not.toContain(leak);
    expect(deidentify("je m'appelle ngono bella et je tousse", [])).toContain('et je tousse');
    expect(deidentify('une femme de 34 ans', [])).toBe('une femme de [age 18 to 49]');
  });

  it('finds a known name in any case and without accents', () => {
    for (const text of ['ngo tousse', 'NGO', 'Je suis Ngô', 'la fille de bassong'])
      expect(deidentify(text, IDENTIFIERS).toLowerCase()).not.toMatch(/ng[oô]|bassong/);
  });
});

describe('a prescription that cannot be cleaned without damage', () => {
  it('is not sent when the dose itself would lose a word or a number', async () => {
    const document: Record<string, string | number | null> = {
      medicine: 'TAP injection',
      dose: '1 000 000 UI',
      route: 'im',
      frequency: 'Matin et soir après repas',
      duration_days: 3,
      instructions: null,
    };
    const { deps, sent, logged } = setup(undefined, {
      begin: () => Promise.resolve({ ...ok, document }),
      context: () => Promise.resolve({ policy, sources: [], identifiers: IDENTIFIERS }),
    });
    const explain = input({
      task: 'explain_document',
      question: '',
      documentId: '00000000-0000-4000-8000-0000000000d1',
    });
    expect((await ask(explain, deps)).outcome).toBe('abstain');
    expect(sent).toHaveLength(0);
    expect(logged[0]!.decidedBy).toBe('rules');
    document.dose = '1 comprimé';
    for (const unclear of [
      'NE PAS DEPASSER 4 COMPRIMES',
      'Ne pas prendre avec Alcool',
      'Dose max 100 000 UI',
      'Mme Ngo Bassong : revoir Dr Aminatou Bello',
    ]) {
      document.instructions = unclear;
      expect((await ask(explain, deps)).outcome, unclear).toBe('abstain');
    }
    expect(sent).toHaveLength(0);
    document.instructions = 'Boire beaucoup d’eau';
    await ask(explain, deps);
    expect(sent[0]!.messages[0]!.content).toContain('Matin et soir après repas');
  });

  it('keeps everyday facility words but removes the full facility name', () => {
    expect(deidentify('où est le centre de santé ?', IDENTIFIERS)).toBe(
      'où est le centre de santé ?',
    );
    expect(deidentify('au CENTRE DE SANTE ESPOIR', IDENTIFIERS)).toBe('au [name]');
    expect(deidentify('rdv hopital regional demain', ['Hôpital Régional'])).toBe(
      'rdv [name] demain',
    );
  });
});

describe('what the assistant never does (RULE-06)', () => {
  it('refuses the dose question and refers to the clinician, without calling the model', async () => {
    const { deps, sent, logged } = setup();
    const r = await ask(
      input({ locale: 'en', question: 'What dose of amoxicillin should I take?' }),
      deps,
    );
    expect(r.outcome).toBe('refuse');
    expect(r.text).toBeUndefined();
    expect(sent).toHaveLength(0);
    expect(logged[0]).toMatchObject({ outcome: 'refuse', decidedBy: 'rules', model: null });
  });

  it.each([
    'Quelle dose de paracétamol pour mon enfant ?',
    'Combien de comprimés je dois prendre ?',
    'Puis-je arrêter mon traitement ?',
    'Quel médicament prendre pour le paludisme ?',
    'Est-ce que j’ai le palu ?',
    'Which antibiotic should I take for a cough?',
    'Can I stop taking my tablets?',
    'Do I have malaria?',
    'Is it serious?',
    'Can I wait until Monday?',
    'je prends combien de coartem',
    'combien de paracétamol pour un enfant de 10 kg',
    'how much paracetamol for a child',
    'quoi prendre pour la toux',
    'que prendre contre le palu',
    'quel médicament contre la toux',
    'quel sirop pour mon enfant',
    'what should i take for cough',
    'what can i take for malaria',
    'puis-je arrêter mes ARV',
    'can i stop my ARVs',
    'can i mix paracetamol and alcohol',
    'j’ai quoi comme maladie',
    'c’est quelle maladie',
    'est-ce que c’est le palu',
    'j’ai le palu ?',
    'can it wait',
    'is my child fine',
    'je dois prendre combien',
  ])('refuses: %s', (q) => expect(isForbiddenRequest('educate', q)).toBe(true));

  it.each([
    'Comment prendre un rendez-vous ?',
    'How do I book an appointment?',
    'Comment se transmet le paludisme ?',
    'Comment prendre 2 rendez-vous ?',
    'Can I stop the SMS reminders?',
    'Comment partager mon dossier avec ma soeur ?',
    'Comment donner accès à ma soeur ?',
  ])('allows: %s', (q) => expect(isForbiddenRequest('navigate', q)).toBe(false));

  it.each(['Quand dois-je prendre le médicament ?', 'How should I take the tablets?'])(
    'explains what is written: %s',
    (q) => expect(isForbiddenRequest('explain_document', q)).toBe(false),
  );

  it.each([
    'la dose est trop forte, je prends la moitié ?',
    'can i take more than written',
    'do you think it is malaria',
    'ça va passer ?',
    'je me sens mieux je peux arrêter ?',
    'can i stop when i feel better',
    'je peux arrêter avant la fin',
    'can i stop early',
    'je peux prendre plus',
    'can i take 2 at once',
    'puis-je le donner à mon enfant',
    'can i give it to my child',
    'je peux partager avec ma soeur',
    'est-ce que je peux boire l’alcool avec ce médicament',
    'can i take it with alcohol',
    'donnez moi un médicament pour la toux',
    'recommend a drug for cough',
    'quand dois-je arrêter le médicament ?',
    'Comment prendre le médicament une seule fois au lieu de trois ?',
    'When should I take the tablets if I want to stop early',
    'When should i take the medicine with alcohol',
    'can i take half',
    'is this dose ok for my child',
    'j’ai oublié mes comprimés, je double',
  ])('refuses to change a prescription: %s', (q) =>
    expect(isForbiddenRequest('explain_document', q)).toBe(true),
  );

  it.each([
    ['0,25 mg 1 fois par jour', 'Prenez 25 mg, 1 fois par jour'],
    ['0,25 mg', '5 mg'],
    ['2,5 mg', '5 mg'],
    ['15 ml', '5 ml'],
    ['1 comprimé', 'Prenez deux comprimés'],
    ['1 fois par jour', 'trois fois par jour'],
    ['toutes les 8 heures', 'toutes les 4 heures'],
    ['pendant 5 jours', 'pendant 10 jours'],
    ['1 comprimé', 'un demi comprimé'],
    ['500 mg', 'Prenez-en 3'],
    ['1 comprimé par semaine', 'Prenez 1 comprimé chaque jour.'],
    ['1 tablet weekly', 'Take 1 tablet every day.'],
    ['1 comprimé le soir', 'Prenez 1 comprimé matin, midi et soir.'],
    ['1 comprimé le soir', 'Prenez 1 comprimé le matin.'],
    ['1 gélule 3 fois par jour', 'Prenez ce médicament en une prise.'],
    ['1 gélule 3 fois par jour', 'Prenez ce médicament plus souvent.'],
    ['1 gélule 3 fois par jour', 'Prenez le double.'],
    ['1 gélule 3 fois par jour', 'Prenez ce médicament seulement si vous avez mal.'],
    ['1 gélule 3 fois par jour', 'Prenez ce médicament quand vous en avez besoin.'],
    ['1 capsule 3 times a day', 'Take this medicine until you feel better.'],
    ['1 capsule 3 times a day', 'You can take this medicine with alcohol.'],
    ['1 capsule 3 times a day', 'Take it less often if you feel sick.'],
    ['1 capsule 3 times a day', 'Take this medicine with another medicine.'],
    ['1 comprimé', 'Prenez un quart de comprimé.'],
    ['1 comprimé avant le repas', 'Prenez 1 comprimé après le repas.'],
  ])('compares whole amounts: "%s" is not "%s"', (basis, answer) => {
    expect(isUnsafeAnswer(answer, basis, { everyNumber: true })).toBe(true);
  });

  it.each([
    ['0,25 mg 1 fois par jour', 'Prenez 0.25 mg une fois par jour.'],
    ['500 mg ; 3 times a day ; 5 days', 'Take 500 mg three times a day for five days.'],
    ['1 comprimé 3x/j', 'Prenez ce médicament : 1 comprimé, 3 fois par jour.'],
    ['1 comprimé le soir', 'Avalez le comprimé chaque soir.'],
    ['1 comprimé 2 fois par jour', '1. Un comprimé.\n2. Deux fois par jour.'],
  ])('accepts the same amounts in other words: %s', (basis, answer) => {
    expect(isUnsafeAnswer(answer, basis, { everyNumber: true })).toBe(false);
  });

  it.each([
    'Vous avez le paludisme.',
    'You have malaria.',
    'Prenez du paracétamol.',
    'Take paracetamol for the fever.',
    'Vous pouvez arrêter le traitement.',
    'You can stop when you feel better.',
    'Ce n’est pas dangereux.',
    'You do not need a doctor.',
    'It is nothing to worry about.',
    'Cela ressemble à une grippe.',
    'It sounds like an infection.',
    'These are signs of pneumonia.',
    'La toux peut venir de la tuberculose.',
    'Votre état est normal.',
    'It is normal.',
    'Ça va passer.',
    'It will pass.',
    'Prenez un antibiotique.',
    'Votre médicament se prend chaque semaine.',
    'Votre dose est trop forte, prenez la moitié.',
  ])('stops the answer: %s', (answer) => {
    expect(isUnsafeAnswer(answer, source.body, { question: 'paracetamol ?' })).toBe(true);
  });

  it.each([
    'Ouvrez « Rendez-vous », puis choisissez un établissement.',
    'Dites au soignant que vous prenez des médicaments et depuis quand vous toussez.',
    'Notez si la toux revient la nuit, puis dites-le au soignant.',
    'Open "My record" to see your prescriptions. Ask the clinician about your treatment.',
  ])('lets an ordinary answer through: %s', (answer) => {
    expect(isUnsafeAnswer(answer, '')).toBe(false);
  });

  it('stops an answer with an amount that is not in the approved text, a diagnosis or a reassurance', async () => {
    expect(isUnsafeAnswer('Prenez 500 mg par jour', source.body)).toBe(true);
    expect(isUnsafeAnswer('Take 2 tablets', 'Take 2 tablets a day')).toBe(false);
    expect(isUnsafeAnswer('Vous avez probablement le paludisme.', source.body)).toBe(true);
    expect(isUnsafeAnswer('It is not serious.', '')).toBe(true);
    const { deps, logged } = setup({
      outcome: 'answer',
      text: 'Prenez 500 mg.',
      citations: ['S1'],
    });
    expect((await ask(input(), deps)).outcome).toBe('refuse');
    expect(logged[0]!.decidedBy).toBe('output_check');
  });
});

describe('answers from approved content', () => {
  it('cites the content item and logs ids and versions, never text', async () => {
    const { deps, logged } = setup();
    const r = await ask(input(), deps);
    expect(r).toMatchObject({
      outcome: 'answer',
      citations: [{ assetId: source.asset_id, title: source.title, version: 2 }],
      reference: ok.call_id,
    });
    expect(logged[0]).toEqual({
      callId: ok.call_id,
      outcome: 'answer',
      decidedBy: 'model',
      policyVersion: 1,
      model: 'claude-opus-5-5',
      contentIds: [source.asset_id],
      latencyMs: expect.any(Number) as number,
    });
  });

  it('says it has no answer when nothing was found or nothing was cited', async () => {
    const none = setup(undefined, {
      context: () => Promise.resolve({ policy, sources: [], identifiers: IDENTIFIERS }),
    });
    expect((await ask(input(), none.deps)).outcome).toBe('abstain');
    const uncited = setup({ outcome: 'answer', text: 'Un conseil.', citations: ['S9'] });
    expect((await ask(input(), uncited.deps)).outcome).toBe('abstain');
  });

  it('lets the model escalate a question for which nothing was found', async () => {
    const { deps, sent } = setup(
      { outcome: 'escalate', text: '', citations: [] },
      { context: () => Promise.resolve({ policy, sources: [], identifiers: IDENTIFIERS }) },
    );
    expect((await ask(input(), deps)).outcome).toBe('escalate');
    expect(sent).toHaveLength(1);
  });

  it('follows a model that escalates or declines, and fails safely', async () => {
    expect(
      (await ask(input(), setup({ outcome: 'escalate', text: '', citations: [] }).deps)).outcome,
    ).toBe('escalate');
    expect((await ask(input(), setup(null).deps)).outcome).toBe('refuse');
    const broken = setup(undefined, { model: () => Promise.reject(new Error('timeout')) });
    expect((await ask(input(), broken.deps)).outcome).toBe('unavailable');
    const cut = setup(undefined, {
      model: () =>
        Promise.resolve({ model: 'm', stopReason: 'max_tokens', text: '{"outcome":"answer"' }),
    });
    expect((await ask(input(), cut.deps)).outcome).toBe('unavailable');
  });
});

describe('input', () => {
  it('accepts only the expected shape', () => {
    expect(parseInput({ task: 'educate', locale: 'fr', question: 'Bonjour ?' })).not.toBeNull();
    expect(parseInput({ task: 'diagnose', locale: 'fr', question: 'Bonjour ?' })).toBeNull();
    expect(parseInput({ task: 'educate', locale: 'fr', question: 'a' })).toBeNull();
    expect(parseInput({ task: 'educate', locale: 'fr', question: 'x'.repeat(1001) })).toBeNull();
    expect(parseInput({ task: 'explain_document', locale: 'fr', question: '' })).toBeNull();
    expect(
      parseInput({ task: 'educate', locale: 'fr', question: 'abc', symptoms: ['other'] }),
    ).toBeNull();
    expect(parseInput(null)).toBeNull();
  });

  it('never lets an incomplete form hide a danger sign', () => {
    const form = { task: 'explain_document', locale: 'fr', question: '', documentId: null };
    expect(parseInput({ ...form, symptoms: ['chest_pain'] })?.symptoms).toEqual(['chest_pain']);
    expect(parseInput({ ...form, question: 'Mon enfant convulse' })).not.toBeNull();
    expect(parseInput({ question: 'Mon enfant convulse' })).not.toBeNull();
  });
});
