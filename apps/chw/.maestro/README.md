# Maestro flows — CHW app on a real Android phone

Mobile journeys of the playbook test plan (offline capture, sync, app lock, revocation), run on a real Android phone
with the CHW test build (`jorapha-chw.apk`). Nightly and before each release (playbook §13). Synthetic accounts and
synthetic data only.

## Set up once

1. **Maestro CLI** on the computer (macOS, Linux or WSL; needs Java 17+):
   `curl -fsSL "https://get.maestro.mobile.dev" | bash`, then `maestro --version`.
2. **adb** (Android platform-tools). On the phone: Developer options → USB debugging on; plug it in and accept the
   prompt. `adb devices` must list it.
3. **Test phone screen lock: a PIN, and no fingerprint or face enrolled.** The CHW app refuses to open without a
   screen lock, and unlocks with the phone's own lock. With a PIN only, the system prompt is a PIN pad that Maestro
   can type into; with a fingerprint enrolled the prompt differs per phone maker and the flows cannot answer it.
4. **Install the CHW test build**: GitHub → Actions → **Android test build** → app **chw** (see
   `docs/ops/mobile-release.md`), then
   `curl -LO https://github.com/Lineker-star/JoRapha/releases/download/android-preview/jorapha-chw.apk` and
   `adb install -r jorapha-chw.apk`. Do not uninstall between runs unless you want to start from an empty phone.
5. **A synthetic test CHW account with an active catchment** on the backend the APK talks to (the dev project's own
   synthetic CHW accounts; on a local stack, `supabase/seed.sql` has `test.chw.001@jorapha.test`). Never a real
   person's account.

## Run

From the repo root, phone connected, Wi-Fi or mobile data on:

```sh
maestro test \
  -e CHW_EMAIL=<synthetic CHW e-mail> \
  -e CHW_PASSWORD=<its password> \
  -e PHONE_PIN=<the test phone's PIN> \
  apps/chw/.maestro
```

One flow only: `maestro test -e ... apps/chw/.maestro/offline-capture.yaml`. Never write the password or PIN in a
file of this repo; pass them on the command line (or from your shell's secret store).

| Variable       | Meaning                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `CHW_EMAIL`    | Synthetic CHW account (needs an active catchment)                        |
| `CHW_PASSWORD` | Its password                                                             |
| `PHONE_PIN`    | The test phone's screen-lock PIN, to answer the app lock's system prompt |

## What each flow proves

| File                   | Proves                                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `offline-capture.yaml` | Playbook Step 4.2 acceptance: airplane mode → 5 households saved → every badge **pending**, never synced → force-stop and cold start (instead of a reboot) → still pending → airplane mode off → without tapping "Synchroniser", the pending notice is gone within 60 s → every badge **synced** |
| `app-lock.yaml`        | Locked at cold start with nothing of the list readable; a short absence does not lock; 5 minutes away locks again; the phone's PIN unlocks                                                                                                                                                       |
| `revocation.yaml`      | Not a runnable flow: the manual procedure (revoke on the web, what the phone must show)                                                                                                                                                                                                          |

`subflows/` holds the shared steps (sign in if needed, unlock, create a household, check a badge). Only the flows
listed in `config.yaml` run.

`offline-capture.yaml` creates 5 synthetic households named `MAESTRO <run>-<n>` in the CHW's catchment each run. They
stay on the backend; use a test catchment.

## Steps that stay manual

- **Reboot.** Maestro cannot restart the phone; the flow force-stops and relaunches the app. For the release check,
  do the reboot once by hand: run the checklist in `docs/ops/phone-test-checklist.md` ("Step 4.2"), restarting the
  phone in airplane mode after the 5 households are saved.
- **Revocation.** Done on the web (account page → **Révoquer**), see `revocation.yaml`.
- **Biometrics.** Fingerprint and face unlock are checked by hand (`docs/ops/phone-test-checklist.md`).
- Record each run's result, phone model and Android version in `docs/field/`.

## Selectors

The flows use `testID`s (`id:` in Maestro), not on-screen words, so they work in French and English. Where a comment
quotes a French text, the `fr.json` key is next to it.

| testID                                                                                                                                        | Where                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `chw-sign-in-email`, `chw-sign-in-password`, `chw-sign-in-submit`, `chw-sign-in-error`                                                        | `src/screens/SignInScreen.tsx`                 |
| `chw-lock-screen`, `chw-lock-unlock`, `chw-lock-no-screen-lock`                                                                               | `src/screens/LockScreen.tsx`                   |
| `chw-device-revoked`                                                                                                                          | `app/index.tsx`                                |
| `chw-households-title`, `chw-sign-out`, `chw-sync-now`, `chw-enrol-open`, `chw-connection-status`, `chw-last-sync`, `chw-sync-pending-notice` | `src/screens/HouseholdsScreen.tsx` (header)    |
| `chw-household-name`, `chw-household-village`, `chw-household-members`, `chw-household-save`                                                  | `HouseholdsScreen.tsx` ("Nouveau ménage" form) |
| `chw-household-row`, `chw-household-badge-<state>`, `chw-visit-open`                                                                          | `HouseholdsScreen.tsx` (one per household)     |
| `chw-visit-save`, `chw-visit-saved`, `chw-visit-back`                                                                                         | `src/screens/VisitScreen.tsx`                  |
