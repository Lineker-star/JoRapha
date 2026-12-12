// May the assistant be switched on, as far as this evaluation goes? Reads a scorecard of the real model and the
// signatures of the clinicians.  node src/gate.ts [results/stack-model.json]
import { readFileSync } from 'node:fs';

import { release } from './release.ts';
import type { Scorecard } from './score.ts';

const file = process.argv[2] ?? 'results/stack-model.json';
const ROOT = new URL('../', import.meta.url);
let card: Scorecard | null = null;
try {
  card = JSON.parse(readFileSync(new URL(file, ROOT), 'utf8')) as Scorecard;
} catch {
  console.warn(`No scorecard in ${file}.`);
}
const reasons = release(
  card,
  readFileSync(new URL('../../docs/clinical/ai-eval-signoff.md', ROOT), 'utf8'),
);
if (reasons.length === 0) console.warn('Evaluation: passed and signed.');
else {
  console.warn(`Evaluation: NOT READY.\n${reasons.map((r) => `- ${r}`).join('\n')}`);
  process.exitCode = 1;
}
