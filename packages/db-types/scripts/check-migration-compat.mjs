#!/usr/bin/env node
// Fails when a migration after BASELINE drops or renames what an older app version may still use (playbook 13.2).
// The rules are in migration-compat.mjs. Run from the repository root: pnpm db:compat
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BASELINE, findProblems, migrationNumber } from './migration-compat.mjs';

const dir = join(process.cwd(), 'supabase', 'migrations');
let failed = 0;
for (const file of readdirSync(dir).sort()) {
  const number = migrationNumber(file);
  if (number === null || number <= BASELINE) continue;
  for (const { line, reason } of findProblems(readFileSync(join(dir, file), 'utf8'))) {
    failed += 1;
    console.error(
      `supabase/migrations/${file}:${line}: ${reason}. Older app versions may still use it: expand now, contract in a ` +
        `later release, and mark that statement with "-- expand-contract: <why it is safe now>".`,
    );
  }
}
if (failed > 0) process.exit(1);
console.log('Migrations are backward compatible (expand/contract check).');
