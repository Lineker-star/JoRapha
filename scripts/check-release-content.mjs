// Stops a production release while the approved emergency notice is missing (owner decision, 2026-12-01).
// Runs before every web build and on every EAS build of the patient app. It only blocks production releases:
//   - Vercel: VERCEL_ENV is "production"
//   - EAS: any build profile that is not listed below as a test profile
//   - anything else (another host, a local release build, "eas update"): run it with JORAPHA_RELEASE=production
// Same rule as approvedNotice() in packages/i18n/src/emergencyNotice.ts; a test keeps the two in step.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEST_PROFILES = ['development', 'preview', 'staging'];

export function isProductionRelease(env) {
  return (
    env.JORAPHA_RELEASE === 'production' ||
    env.VERCEL_ENV === 'production' ||
    (Boolean(env.EAS_BUILD_PROFILE) && !TEST_PROFILES.includes(env.EAS_BUILD_PROFILE))
  );
}

/** The fields that are missing or not valid. */
export function missingNoticeFields(content) {
  const notice = content !== null && typeof content === 'object' ? content : {};
  const missing = ['version', 'approvedBy', 'approvedOn', 'fr', 'en'].filter(
    (field) => typeof notice[field] !== 'string' || notice[field].trim() === '',
  );
  if (!missing.includes('approvedOn') && !/^\d{4}-\d{2}-\d{2}$/.test(notice.approvedOn)) {
    missing.push('approvedOn');
  }
  return missing;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (isProductionRelease(process.env)) {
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
}
