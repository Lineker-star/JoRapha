#!/usr/bin/env node
// Fails when a migration after BASELINE drops, renames or narrows what an older app version may still use
// (playbook 13.2). The rules are in migration-compat.mjs. Run from the repository root: pnpm db:compat
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { apiFunctionsDefined, BASELINE, inspect, migrationNumber } from './migration-compat.mjs';

const dir = join(process.cwd(), 'supabase', 'migrations');
let failed = 0;
// Every api function defined so far: an older client may call it.
const earlier = new Set();
// Numeric order (a timestamped name sorts after 0055 either way), as the Supabase CLI applies them.
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort((a, b) => (migrationNumber(a) ?? 0) - (migrationNumber(b) ?? 0) || a.localeCompare(b));
for (const file of files) {
  const number = migrationNumber(file);
  // Fail closed: a .sql file the CLI may apply but this check cannot place is never skipped silently.
  if (number === null) {
    failed += 1;
    console.error(`supabase/migrations/${file}: not a migration file name (<number>_<name>.sql).`);
    continue;
  }
  const sql = readFileSync(join(dir, file), 'utf8');
  const defined = apiFunctionsDefined(sql);
  if (number <= BASELINE) {
    for (const name of defined) earlier.add(name);
    continue;
  }
  const { problems, marked } = inspect(sql, earlier);
  for (const name of defined) earlier.add(name);
  for (const { line, reason } of problems) {
    failed += 1;
    console.error(
      `supabase/migrations/${file}:${line}: ${reason}. Older app versions may still use it: expand now, contract in a ` +
        `later release, and mark that statement "-- expand-contract: #<expand PR> <why it is safe now>".`,
    );
  }
  // Every deliberate contract step stays visible in the CI log.
  for (const { line } of marked) {
    console.log(
      `::notice file=supabase/migrations/${file},line=${line}::Contract step (expand-contract marker)`,
    );
  }
}
if (failed > 0) process.exit(1);
console.log('Migrations are backward compatible (expand/contract check).');
