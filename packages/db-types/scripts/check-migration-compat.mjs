#!/usr/bin/env node
// Fails when a new migration drops, renames or narrows what an older app version may still use (playbook 13.2), or
// when a file is added among the merged migrations (migration-baseline.json). Rules in migration-compat.mjs. Run: pnpm db:compat
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  addDefinitions,
  apiFunctionsDefined,
  BASELINE,
  inspect,
  migrationNumber,
} from './migration-compat.mjs';

const baseline = new Set(
  JSON.parse(readFileSync(new URL('./migration-baseline.json', import.meta.url), 'utf8')),
);
const dir = join(process.cwd(), 'supabase', 'migrations');
let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(message);
};
// Every api function defined so far, with its parameters: an older client may call it.
const earlier = new Map();
// Numeric order, as the Supabase CLI applies them.
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort((a, b) => (migrationNumber(a) ?? 0) - (migrationNumber(b) ?? 0) || a.localeCompare(b));
for (const name of baseline) {
  if (!files.includes(name)) fail(`supabase/migrations/${name}: a merged migration was removed.`);
}
for (const file of files) {
  const number = migrationNumber(file);
  // Fail closed: a .sql file the CLI may apply but this check cannot place is never skipped silently.
  if (number === null) {
    fail(`supabase/migrations/${file}: not a migration file name (<number>_<name>.sql).`);
    continue;
  }
  const sql = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
  if (baseline.has(file)) {
    addDefinitions(earlier, apiFunctionsDefined(sql));
    continue;
  }
  if (number <= BASELINE) {
    fail(`supabase/migrations/${file}: numbered among the merged migrations. Use the next number.`);
    continue;
  }
  const { problems, marked, notices } = inspect(sql, earlier);
  addDefinitions(earlier, apiFunctionsDefined(sql));
  for (const { line, reason } of problems) {
    fail(
      `supabase/migrations/${file}:${line}: ${reason}. Older app versions may still use it: expand now, contract in a ` +
        `later release, and mark that statement "-- expand-contract: #<expand PR> <why it is safe now>".`,
    );
  }
  // Deliberate contract steps and allowed-but-sensitive changes stay visible in the CI log.
  for (const { line } of marked)
    console.log(
      `::notice file=supabase/migrations/${file},line=${line}::Contract step (expand-contract marker)`,
    );
  for (const { line, message } of notices)
    console.log(`::notice file=supabase/migrations/${file},line=${line}::${message}`);
}
if (failed > 0) process.exit(1);
console.log('Migrations are backward compatible (expand/contract check).');
