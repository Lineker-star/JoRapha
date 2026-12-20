// Usage: node scripts/check-android-permissions.mjs <patient|chw> <file with aapt2 output>
// Prints the permissions found and exits 1 when the build must not go out (rules in android-permissions.mjs).
import { readFileSync } from 'node:fs';

import { checkPermissions } from './android-permissions.mjs';

const [app, file] = process.argv.slice(2);
if (!app || !file) {
  console.error(
    'Usage: node scripts/check-android-permissions.mjs <patient|chw> <aapt2 output file>',
  );
  process.exit(2);
}
const result = checkPermissions(app, readFileSync(file, 'utf8'));
console.log(`Permissions asked for by the ${app} app:`);
for (const permission of result.permissions) console.log(`  ${permission}`);
if (!result.ok) {
  console.error(`::error::${result.problem}`);
  process.exit(1);
}
console.log('Permission check passed.');
