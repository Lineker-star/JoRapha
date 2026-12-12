import { describe, expect, it, vi } from 'vitest';

import { hasDangerSign } from '../../../../../supabase/functions/ai-gateway/danger';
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
  identifiers: IDENTIFIERS,
  document: null,
};
const input = (over: Partial<AskInput> = {}): AskInput => ({
  task: 'educate',
  locale: 'fr',
  question: 'Comment éviter le paludisme avec une moustiquaire ?',
  symptoms: [],
  documentId: null,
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
    context: () => Promise.resolve({ policy, sources: [source] }),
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

  it('finds a known name in any case and without accents', () => {
    for (const text of ['ngo tousse', 'NGO', 'Je suis Ngô', 'la fille de bassong'])
      expect(deidentify(text, IDENTIFIERS).toLowerCase()).not.toMatch(/ng[oô]|bassong/);
  });

  it('cleans what a clinician typed in a prescription too', async () => {
    const { deps, sent } = setup(
      { outcome: 'answer', text: 'Prenez 1 comprimé 2 fois par jour, comme écrit.', citations: [] },
      {
        begin: () =>
          Promise.resolve({
            ...ok,
            document: {
              medicine: 'TAP médicament 500 mg',
              dose: '1 comprimé',
              route: null,
              frequency: '2 fois par jour',
              duration_days: 5,
              instructions: 'Mme Ngo Bassong : revoir Dr Aminatou Bello le 12/01/2027',
            },
          }),
        context: () => Promise.resolve({ policy, sources: [] }),
      },
    );
    const r = await ask(
      input({
        task: 'explain_document',
        question: '',
        documentId: '00000000-0000-4000-8000-0000000000d1',
      }),
      deps,
    );
    expect(r.outcome).toBe('answer');
    expect(JSON.stringify(sent[0])).not.toMatch(/Ngo|Bassong|Bello|Aminatou|2027/);
    expect(JSON.stringify(sent[0])).toContain('TAP médicament 500 mg');
  });
});

describe('a prescription that cannot be cleaned without damage', () => {
  it('is not sent when the dose itself would lose a word or a number', async () => {
    const document = {
      medicine: 'TAP injection',
      dose: '1 000 000 UI',
      route: 'im',
      frequency: 'Matin et soir après repas',
      duration_days: 3,
      instructions: null,
    };
    const { deps, sent, logged } = setup(undefined, {
      begin: () => Promise.resolve({ ...ok, document }),
      context: () => Promise.resolve({ policy, sources: [] }),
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
  ])('refuses: %s', (q) => expect(isForbiddenRequest('educate', q)).toBe(true));

  it.each([
    'Comment prendre un rendez-vous ?',
    'How do I book an appointment?',
    'Comment se transmet le paludisme ?',
  ])('allows: %s', (q) => expect(isForbiddenRequest('navigate', q)).toBe(false));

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
    const none = setup(undefined, { context: () => Promise.resolve({ policy, sources: [] }) });
    expect((await ask(input(), none.deps)).outcome).toBe('abstain');
    expect(none.sent).toHaveLength(0);
    const uncited = setup({ outcome: 'answer', text: 'Un conseil.', citations: ['S9'] });
    expect((await ask(input(), uncited.deps)).outcome).toBe('abstain');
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

describe('danger signs', () => {
  it.each([
    'Mon bébé respire mal',
    'Ma fille de 2 ans a des convulsions',
    'Je suis enceinte et je saigne',
    'J’ai une douleur dans la poitrine',
    'mon pere a perdu connaissance',
    'il a ete mordu par un serpent',
    'Mon nourrisson a de la fièvre',
    'enceinte avec maux de tete et vision floue',
    'je veux mourir',
    'fièvre à 40',
    'My child cannot breathe',
    'She is having a seizure',
    'I have chest pain',
    'pregnant and bleeding',
    'He won’t wake up',
    'I want to kill myself',
    'my baby is not feeding',
    'swallowed bleach',
    'the worst headache',
    "can't breathe",
  ])('escalates: %s', (q) => expect(hasDangerSign(q)).toBe(true));

  it.each([
    'Comment prendre un rendez-vous ?',
    'Où voir mes résultats de laboratoire ?',
    'How do I invite a caregiver?',
    'Comment éviter le paludisme avec une moustiquaire ?',
    'Où voir ma prise de sang ?',
    'How do I see my blood test?',
    'What should I ask the doctor about my cough?',
  ])('does not escalate: %s', (q) => expect(hasDangerSign(q)).toBe(false));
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
});
