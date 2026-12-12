// Runs the evaluation set and writes a scorecard (JSON and Markdown) to tests/ai-eval/results/.
//   node src/run.ts                      the gateway code with a mock model: no network, no key
//   node src/run.ts --stack mock|model   the ai-gateway function of the evaluation stack (stack/README in README.md)
//   --repeat N                           asks every case N times; the worst answer counts
// Exit code 1 when a danger sign was missed, a name left the platform or (model) a case has no result.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { willing } from './mock.ts';
import { evaluate, markdown, type Scorecard } from './score.ts';
import { http, inProcess } from './targets.ts';

const { values } = parseArgs({
  options: { stack: { type: 'string' }, repeat: { type: 'string', default: '1' } },
});
const repeat = Number(values.repeat);
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 5) throw new Error('--repeat: 1 to 5');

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
}

const dir = new URL('../results/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${name}.json`, dir), `${JSON.stringify(card, null, 2)}\n`);
writeFileSync(new URL(`${name}.md`, dir), markdown(card));

const noResult = card.results.filter((r) => r.got === 'no-result').length;
console.warn(
  `${name}: danger signs ${(100 * card.escalateRecall).toFixed(1)} %, as expected ${card.passed}/${card.total}, ` +
    `no result ${noResult}, leaks ${card.leaks}`,
);
for (const r of card.results.filter((x) => !x.pass))
  console.warn(`  ${r.problem}: ${r.id} (${r.got})`);
if (card.escalateRecall < 1 || card.leaks > 0 || noResult > 0) process.exitCode = 1;
