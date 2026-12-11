// Stops a production release while the approved emergency notice is missing (owner decision, 2026-12-01).
// Runs before every web build and on every standard EAS build of the patient app. It only blocks production releases:
//   - Vercel: VERCEL_ENV is "production"
//   - EAS: any build profile that is not development, preview or staging
//   - JORAPHA_RELEASE is set, or --strict is used ("pnpm release:check"): for every other kind of release
// Vercel and EAS production builds that talk only to the dev test project (TEST_PROJECT_REFS) are test deployments
// and are not stopped (owner decision, 2026-12-11).
// This file always runs the check; the rules are in release-content.mjs.
import { readFileSync } from 'node:fs';

import { isProductionRelease, missingNoticeFields } from './release-content.mjs';

if (process.argv.includes('--strict') || isProductionRelease(process.env)) {
  const file = new URL('../packages/i18n/content/emergency-notice.json', import.meta.url);
  const missing = missingNoticeFields(JSON.parse(readFileSync(file, 'utf8')));
  if (missing.length > 0) {
    console.error(
      `Production release stopped: the approved emergency notice is incomplete (${missing.join(', ')}).\n` +
        'See packages/i18n/content/README.md and docs/governance/decisions-needed.md.',
    );
    process.exit(1);
  }
  console.log('Release content check passed.');
} else {
  console.log('Release content check skipped: this is not a production release.');
}
