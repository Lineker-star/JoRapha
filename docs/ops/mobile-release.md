# Mobile releases — Android test build (.apk)

**For:** the product owner. **Status:** the pipeline is ready; the four one-time steps below need your accounts.

The landing page shows **"Download for Android (.apk)"**. It links to a fixed address that the **Android test
build** workflow updates each time it runs:

`https://github.com/Lineker-star/JoRapha/releases/download/android-preview/jorapha-patient.apk`

Test builds use **synthetic data only** and point at the dev backend. They are never submitted to a store. The
repository is public, so anyone can download this file: never build it against real patient data.

## One-time setup (your accounts)

1. **Create the EAS project for the patient app.** On your computer, signed in to the Expo account `rektech`:

   ```sh
   cd apps/patient
   npx eas-cli@27.11.0 login
   npx eas-cli@27.11.0 init
   ```

   Because `app.config.ts` is dynamic, `init` prints the project id instead of writing it. Put it in
   `apps/patient/app.config.ts` (`const EAS_PROJECT_ID = '<id>';`) through a pull request. It is public, not a secret.

2. **Set the app's public settings in EAS.** expo.dev → project `jorapha-patient` → Environment variables →
   environment **preview**:
   - `EXPO_PUBLIC_SUPABASE_URL` = `https://okniddsbpzjflpdgtyax.supabase.co` (dev)
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the dev **publishable** key. Never the secret / `service_role` key.

3. **Give GitHub an Expo token.** expo.dev → Account settings → Access tokens → create a token named
   `github-android-preview`. GitHub → repository Settings → Secrets and variables → Actions → New repository secret
   `EXPO_TOKEN`. Never paste it anywhere else.

4. **Android signing.** The first build asks EAS to create the Android keystore. Because the workflow runs
   non-interactively, run one build on your computer first so EAS can create and store the keystore:

   ```sh
   cd apps/patient
   npx eas-cli@27.11.0 build --platform android --profile preview
   ```

   Answer "yes" to generating a new keystore. EAS keeps it; nothing is committed.

## Push notices (optional, your accounts)

The app works without this; it then says that notices are not available and still lists them in its Notifications tab.

1. **Firebase (Android).** console.firebase.google.com → create a project → add an Android app with the package
   `cm.jorapha.patient` → download `google-services.json`. Never commit it.
2. **Give the file to EAS.** expo.dev → project `jorapha-patient` → Environment variables → **preview** → new variable
   of type **file** named `GOOGLE_SERVICES_JSON`.
3. **Let Expo send.** Firebase → Project settings → Service accounts → generate a key, then expo.dev → project →
   Credentials → Android → FCM V1 service account key. It is a secret: upload it only there.
4. Run the Android test build again (below).
5. **Sending stays off on the server** until the ADR-004 privacy and hosting reviews pass and you approve (Step 3.1,
   decision 9). Then a platform administrator turns the `push` channel on (`api.set_notification_channel`), and the
   `notify-worker` function needs its schedule and its `EXPO_ACCESS_TOKEN` secret.

Before step 5, also: check that migration 0052 is on that database (the server forgets a phone's token), change the text
`mobile.app.push.on`, which says that JoRapha does not send yet, and try on a real phone: sign out, sign out offline, and a
second account.

iPhone push needs the Apple Developer account (see iPhone below).

## Each new test build

GitHub → Actions → **Android test build** → Run workflow (branch `main`). It takes about 15–30 minutes. When it is
green, the landing page button downloads the new version. The release page also shows its SHA-256.

## The CHW app test build (Step 4.3)

GitHub → Actions → **Android test build** → Run workflow → app **chw**. It publishes
`https://github.com/Lineker-star/JoRapha/releases/download/android-preview/jorapha-chw.apk` (not linked from the landing
page). Before the first run, on expo.dev open the project **@rektech/jorapha-chw** → Environment variables → **preview**
and add `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same values as the patient app) and
`EXPO_PUBLIC_POWERSYNC_URL` (your PowerSync instance URL, connected to the dev Supabase project). The phone needs a
screen lock (PIN, pattern or fingerprint): the CHW app refuses to open without one.

## Installing on a phone

1. Open the landing page on the phone and tap **Download for Android (.apk)**.
2. Open the downloaded file. If Android asks, allow your browser to "install unknown apps" for this one install.
3. To update, download and install again over the old version (same signing key, so your data is kept).

## Before the app is useful against dev

- The dev database must have every migration (the new project starts empty): `docs/ops/test-environment.md`
  section 1.
- Registration is closed on hosted projects until the privacy notice and age rules are approved
  (`docs/governance/decisions-needed.md` section 7).

## iPhone

iOS needs an Apple Developer account (paid), then a TestFlight build (`eas build --platform ios --profile preview`
with `distribution: internal` or `eas submit` to TestFlight). Not set up yet.

## Production (Play Store)

The `production` profile builds an Android App Bundle. Production builds stop at the release check until the
approved emergency notice exists, unless they talk only to the dev test project (`TEST_PROJECT_REFS`) (`packages/i18n/content/README.md`), and no production backend exists before the
playbook section 14 gates pass.

The release build runs in GitHub Actions ("Android release build", `.github/workflows/android-release.yml`):

1. One-time (owner):
   - Settings → Environments → New environment `mobile-release` → Required reviewers: yourself; Wait timer: 10
     minutes; Deployment branches and tags: selected tags `v[0-9]*`. The gate job refuses to go on until the
     environment has required reviewers.
   - In that environment, add the secret `EXPO_RELEASE_TOKEN` (a separate Expo access token, used only for store
     builds). The repository secret `EXPO_TOKEN` stays for test builds only.
     An Expo token is not limited to one build profile: before any production value goes into the EAS
     "production" environment, give it "Secret" visibility there, or make `EXPO_TOKEN` an EAS robot that cannot read
     production variables.
   - Settings → Rules → New tag ruleset: target `v*`; restrict creations, updates and deletions to yourself. Without
     it, someone with write access could push a tag whose copy of this workflow has no gate (the environment
     approval and its secret still hold).
2. Tag the commit on `main` (`git tag -s v0.1.0 && git push origin v0.1.0`), then Actions → "Android release build"
   → Use workflow from: the tag → choose the app → Run workflow.
3. The gate job refuses a branch, a tag off `main`, and a missing emergency notice (`pnpm release:check`, strict:
   the test-project exception does not apply here). Then the build waits for your approval.
4. EAS builds the `production` profile (.aab). The workflow reads the bundle's manifest and applies the same
   permission rules as the test build (`scripts/android-permissions.mjs`); it fails if none can be read.
5. The .aab, its SHA-256 and a version note are kept as the run's artifact for 30 days. Uploading to the Play Store
   is by hand (Play Console, internal testing first) until a Play service account exists.
