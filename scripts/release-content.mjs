// Rules of the release check (scripts/check-release-content.mjs), separate so they can be tested.
// missingNoticeFields follows the same rule as approvedNotice() in packages/i18n/src/emergencyNotice.ts; a test keeps
// the two in step. Only this check also refuses future dates: the app must not depend on the phone's clock.

const TEST_PROFILES = ['development', 'preview', 'staging'];

// Supabase projects that hold made-up data only (the dev project; owner decision 2026-12-11). A Vercel or EAS
// "production" build that talks to one of them is a test deployment, so the check does not stop it. Staging and the
// real production project are never listed. JORAPHA_RELEASE and --strict still always apply the check.
export const TEST_PROJECT_REFS = ['okniddsbpzjflpdgtyax'];

function projectRef(url) {
  try {
    const { hostname } = new URL(url);
    return hostname.endsWith('.supabase.co') ? hostname.split('.')[0] : null;
  } catch {
    return null;
  }
}

/** True when the build talks only to a listed test project (both the web and the app variables, when set). */
export function targetsTestProject(env) {
  const urls = [env.NEXT_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_URL].filter(
    (url) => typeof url === 'string' && url.trim() !== '',
  );
  return urls.length > 0 && urls.every((url) => TEST_PROJECT_REFS.includes(projectRef(url.trim())));
}

export function isProductionRelease(env) {
  const release = env.JORAPHA_RELEASE?.trim();
  if (!release && targetsTestProject(env)) return false;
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
