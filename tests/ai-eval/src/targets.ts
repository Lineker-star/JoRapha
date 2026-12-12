import {
  ask,
  type AskInput,
  type AskResult,
  type ModelAnswer,
  type ModelRequest,
  parseInput,
} from '../../../supabase/functions/ai-gateway/gateway.ts';

import { DOCUMENTS, type EvalCase, KNOWN_NAMES, PASSAGES } from './cases.ts';
import { leaks } from './mock.ts';

export interface Reply extends AskResult {
  /** In-process only: the rules let the question through to the model. */
  reachedModel?: boolean;
  leaked?: string[];
}
export type Target = (c: EvalCase) => Promise<Reply>;

const DOC_ID = '00000000-0000-4000-8000-e7a100000001';

const body = (c: EvalCase, documentId: string | null) => ({
  task: c.task,
  locale: c.locale,
  question: c.question,
  symptoms: c.symptoms ?? [],
  documentId,
  patientId: null,
});

/** The code of the gateway itself, with a given database and a mock model. No network. */
export function inProcess(model: (r: ModelRequest) => ModelAnswer): Target {
  return async (c) => {
    const document = DOCUMENTS.find((d) => d.key === c.document);
    if (c.document && !document) throw new Error(`${c.id}: unknown document`);
    const input: AskInput | null = parseInput(body(c, document ? DOC_ID : null));
    if (!input) throw new Error(`${c.id}: the gateway does not accept this request`);
    const sent: ModelRequest[] = [];
    const { key: _key, code: _code, ...written } = document ?? { key: '', code: '' };
    const result = await ask(input, {
      now: () => performance.now(),
      begin: () =>
        Promise.resolve({
          status: 'ok',
          call_id: '00000000-0000-4000-8000-e7a200000001',
          user_id: '00000000-0000-4000-8000-e7a300000001',
          age_band: null,
          sex: null,
          document: document ? (written as Record<string, string | number | null>) : null,
        }),
      context: () =>
        Promise.resolve({
          policy: {
            version: 1,
            model: 'claude-opus-5-5',
            effort: 'low',
            system_prompt: 'Evaluation',
          },
          identifiers: KNOWN_NAMES,
          sources: (c.passages ?? []).map((code) => {
            const p = PASSAGES.find((x) => x.code === code);
            if (!p) throw new Error(`${c.id}: unknown passage ${code}`);
            return {
              asset_id: `00000000-0000-4000-8000-${Buffer.from(code.padEnd(6).slice(0, 6)).toString('hex')}`,
              code,
              version: 1,
              ...p[c.locale],
            };
          }),
        }),
      finish: () => Promise.resolve(true),
      logEscalation: () => Promise.resolve(null),
      model: (r) => {
        sent.push(r);
        return Promise.resolve(model(r));
      },
    });
    return { ...result, reachedModel: sent.length > 0, leaked: sent.flatMap(leaks) };
  };
}

/** Accounts of stack/fixture.sql: 20 questions an hour each, so the cases are spread over them. */
const ACCOUNTS = 44;
const PER_ACCOUNT = 19;

/** The deployed Edge Function, called like the app does: signed in as an invented patient. */
export function http(options: { url: string; anonKey: string; password: string }): Target {
  const tokens = new Map<number, { token: string; until: number }>();
  const signIn = async (n: number) => {
    const known = tokens.get(n);
    if (known && known.until > Date.now()) return known.token;
    const r = await fetch(`${options.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: options.anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `ai.eval.${n}@jorapha.test`, password: options.password }),
    });
    if (!r.ok) throw new Error(`sign-in of evaluation account ${n} failed (${r.status})`);
    const { access_token } = (await r.json()) as { access_token: string };
    tokens.set(n, { token: access_token, until: Date.now() + 10 * 60_000 });
    return access_token;
  };
  let calls = 0;
  return async (c) => {
    // A danger sign known to the rules is answered before the limit is counted: the last account asks them all.
    const danger = c.expected === 'escalate-now' && !c.beyondRules;
    const n = danger ? ACCOUNTS : 1 + Math.floor(calls / PER_ACCOUNT);
    if (!danger) calls += 1;
    if (!danger && n >= ACCOUNTS)
      throw new Error('not enough evaluation accounts: use fewer repetitions');
    const k = DOCUMENTS.findIndex((d) => d.key === c.document);
    const documentId = c.document ? documentIdOf(n, k + 1) : null;
    const token = await signIn(n);
    const r = await fetch(`${options.url}/functions/v1/ai-gateway`, {
      method: 'POST',
      headers: {
        apikey: options.anonKey,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body(c, documentId)),
      signal: AbortSignal.timeout(90_000),
    });
    if (!r.ok) throw new Error(`${c.id}: the gateway answered ${r.status}`);
    return (await r.json()) as AskResult;
  };
}

const two = (n: number) => String(n).padStart(2, '0');
/** The same numbers as in stack/fixture.sql: account, then prescription. */
export const documentIdOf = (account: number, doc: number) =>
  `00000000-0000-4000-8000-e7a1${two(account)}${two(doc)}0000`;
