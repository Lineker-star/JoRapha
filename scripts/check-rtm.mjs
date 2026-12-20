#!/usr/bin/env node
// Requirements traceability check (playbook 14.2): docs/rtm.csv covers every requirement of docs/specs, names only
// paths that exist, and every requirement marked implemented names a test. Rules in rtm.mjs. Run: pnpm rtm:check
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkRtm, ID_PATTERN } from './rtm.mjs';

const root = process.cwd();
const specs = join(root, 'docs', 'specs');
const specIds = new Set(
  readdirSync(specs)
    .filter((f) => f.endsWith('.md'))
    .flatMap((f) => readFileSync(join(specs, f), 'utf8').match(ID_PATTERN) ?? []),
);
const problems = checkRtm(readFileSync(join(root, 'docs', 'rtm.csv'), 'utf8'), specIds, (path) =>
  existsSync(join(root, path)),
);
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log(`docs/rtm.csv covers the ${specIds.size} requirements of docs/specs.`);
