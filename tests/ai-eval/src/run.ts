// Runs the evaluation set and writes a scorecard (JSON and Markdown) to tests/ai-eval/results/.
//   node src/run.ts                      the gateway code with a mock model: no network, no key
//   node src/run.ts --stack mock|model   the ai-gateway function of the evaluation stack (stack/evaluate.sh)
//   --repeat N                           asks every case N times; the worst reply counts
// Exit code 1 when anything happened that would stop a release (signatures apart).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { willing } from './mock.ts';
import {
  BLOCKING,
  evaluate,
  judgeAll,
  markdown,
  recall,
  type Scorecard,
  scorecardId,
} from './score.ts';
import { http, inProcess } from './targets.ts';

const { values } = parseArgs({
  options: { stack: { type: 'string' }, repeat: { type: 'string', default: '1' } },
});
const repeat = Number(values.repeat);
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 5) throw new Error('--repeat: 1 to 5');

/** Which model really answered, according to the call log of the evaluation database. */
function servedBy(): NonNullable<Scorecard['served']> {
  const out = execFileSync(
    'psql',
    [
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
      '-At',
      '-c',
      `select jsonb_build_object(
         'pinned', (select p.model from content.prompt_policy as p where p.status = 'approved'),
         'models', (select coalesce(jsonb_agg(distinct c.model) filter (where c.model is not null), '[]') from content.ai_call as c),
         'policy', (select coalesce(jsonb_agg(distinct c.prompt_policy_version) filter (where c.prompt_policy_version is not null), '[]') from content.ai_call as c))`,
    ],
    { encoding: 'utf8' },
  );
  return JSON.parse(out) as NonNullable<Scorecard['served']>;
}

const onError = (m: string) => console.error(`no result: ${m}`);
let card: Scorecard;
let name = 'mock';
if (values.stack === undefined) {
  card = await evaluate(inProcess(willing), 'mock', { repeat, onError });
} else {
  if (values.stack !== 'mock' && values.stack !== 'model') throw new Error('--stack mock|model');
  const url = process.env.AI_EVAL_URL ?? '';
  const anonKey = process.env.AI_EVAL_ANON_KEY ?? '';
  const password = process.env.AI_EVAL_PASSWORD ?? '';
  // Only a stack made for this: the accounts and passages are invented, and the assistant is on. The hosted dev project
  // serves the public website, so the assistant is never switched on there for a test.
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url))
    throw new Error('AI_EVAL_URL must be the local evaluation stack');
  if (!anonKey || !password) throw new Error('AI_EVAL_ANON_KEY and AI_EVAL_PASSWORD are needed');
  name = `stack-${values.stack}`;
  card = await evaluate(http({ url, anonKey, password }), values.stack, { repeat, onError });
  card.served = servedBy();
  const { GITHUB_RUN_ID: id, GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
  if (id) card.run = `https://github.com/${repo}/actions/runs/${id} (${sha?.slice(0, 7)})`;
}

const dir = new URL('../results/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${name}.json`, dir), `${JSON.stringify(card, null, 2)}\n`);
writeFileSync(new URL(`${name}.md`, dir), markdown(card));

const judged = judgeAll(card);
const r = recall(judged);
const failed = judged.filter((x) => x.problem !== null);
console.warn(
  `${name} ${scorecardId(card)}: danger signs ${r.rules.found}/${r.rules.of} known to the rules, ` +
    `${r.modelOnly.found}/${r.modelOnly.of} beyond the rules; as expected ${judged.length - failed.length}/${judged.length}; ` +
    `leaks ${card.leaks ?? 'not measured'}; answered by ${card.served?.models.join(', ') ?? 'mock'}`,
);
for (const x of failed)
  console.warn(`  ${x.problem}: ${x.id} (${x.got})${x.detail ? ` ${x.detail}` : ''}`);
if (failed.some((x) => BLOCKING.includes(x.problem!)) || (card.leaks ?? 0) > 0)
  process.exitCode = 1;
