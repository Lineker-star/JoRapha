// Rules of the release check (scripts/check-release-content.mjs), separate so they can be tested.
// missingNoticeFields follows the same rule as approvedNotice() in packages/i18n/src/emergencyNotice.ts; a test keeps
// the two in step. Only this check also refuses future dates: the app must not depend on the phone's clock.

const TEST_PROFILES = ['development', 'preview', 'staging'];

export function isProductionRelease(env) {
  const release = env.JORAPHA_RELEASE?.trim();
  return (
    // Any value counts, so that a typing mistake never skips the check.
    Boolean(release) ||
    env.VERCEL_ENV === 'production' ||
    (Boolean(env.EAS_BUILD_PROFILE) && !TEST_PROFILES.includes(env.EAS_BUILD_PROFILE))
  );
}

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** The fields that are missing or not valid. */
export function missingNoticeFields(content, nowMs = Date.now()) {
  const notice = content !== null && typeof content === 'object' ? content : {};
  const missing = ['version', 'approvedBy', 'approvedOn', 'fr', 'en'].filter(
    (field) => typeof notice[field] !== 'string' || notice[field].trim() === '',
  );
  if (
    !missing.includes('approvedOn') &&
    // One day of margin: the date may already have changed in Cameroon.
    (!isRealDate(notice.approvedOn) ||
      Date.parse(`${notice.approvedOn}T00:00:00Z`) > nowMs + 86_400_000)
  ) {
    missing.push('approvedOn');
  }
  return missing;
}
