# Test environment — jorapha-dev, Vercel and the Android test build

**For:** the product owner. **Applies to:** the dev project only (`okniddsbpzjflpdgtyax`). **Never** run the setup on
a production project: production is locked with `api.lock_production_environment()` when it is created (Step 13.2).

A hosted project starts with registration closed and no administrator. These steps turn `jorapha-dev` into a test
environment that you can use from Vercel and from the Android test build. **Made-up data only.**

## 1. Push the database (your Supabase login)

The CLI on the build machine has no access to the project, so this runs on your computer:

```sh
pnpm supabase login
pnpm supabase link --project-ref okniddsbpzjflpdgtyax
pnpm supabase migration list --remote          # check what is already applied
pnpm supabase db push --remote --dry-run       # the new project is empty: it lists every migration, 0001 … 0027
pnpm supabase db push --remote                 # never pass --include-seed
```

**If it stops at "Initialising login role…" and then "Connection timed out"**, your network cannot reach the
Supabase database pooler (this happens on some connections in Cameroon). Use the GitHub workflow instead, which runs
the same `supabase db push` from GitHub:

1. GitHub → Settings → Environments → **New environment** `dev-database`. Set its rules **before** adding the secret:
   deployment branches **main only**, required reviewer **you**.
2. Supabase → project `okniddsbpzjflpdgtyax` → **Connect** → Session pooler → copy the URI and put your database password
   in it. In the `dev-database` environment, add it as the secret `DEV_DB_URL` (never in a file, chat or commit). It
   reaches only the dev database, not staging, production or your Supabase account.
3. Actions → **Dev database push** → Run workflow on `main`, type `okniddsbpzjflpdgtyax` in the confirm box, leave
   "Apply" unticked first: the log lists what would be applied. Run it again with "Apply" ticked.

**Stop** if `migration list` shows migrations already applied that you did not push: the project is meant to be new
and empty. Ask before going further.

Then deploy the Edge Functions used by the apps:

```sh
pnpm supabase functions deploy sync-ingest --project-ref okniddsbpzjflpdgtyax
pnpm supabase functions deploy credential-documents --project-ref okniddsbpzjflpdgtyax
pnpm supabase functions deploy livekit-token --project-ref okniddsbpzjflpdgtyax
```

Video and audio calls need a LiveKit Cloud project (ADR-007). Create it in your own LiveKit account, then set its
three values as **Edge Function secrets** in Supabase → Edge Functions → Secrets: `LIVEKIT_URL` (`wss://<project>.livekit.cloud`),
`LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. Never put them in a file, chat or commit, and prefer the dashboard to
the command line (a command line keeps the secret in your shell history). Without them the call screen says "not
set up yet" and messages still work.

In LiveKit Cloud, leave recording (Egress) off.

## 2. Hosted Auth settings (Supabase dashboard)

Authentication → URL Configuration (already set by `supabase config push`, from `[remotes.dev.auth]` in
`supabase/config.toml`):

- **Site URL:** your Vercel address (e.g. `https://jo-rapha.vercel.app`).
- **Redirect URLs:** add only exact addresses you own, never a wildcard on the team suffix (anyone can create a
  Vercel project whose name matches it): `https://jo-rapha.vercel.app/**`, the main-branch address
  `https://jo-rapha-git-main-megajtechnologies-3208s-projects.vercel.app/**`, and `jorapha-patient://**` for the app.

Authentication → Providers → Email: on. Authentication → Multi-factor: TOTP on.

## 3. Create your account, then make it the first administrator

1. On the Vercel site, click **Create an account**, enter your e-mail and open the link you receive (this creates
   and confirms the account), then sign out.
2. On your computer, with the **secret key** from Supabase → Project Settings → API Keys (`sb_secret_…`; type it in
   your own terminal, never in a file, chat or commit), run once (PowerShell):

   ```powershell
   $key = Read-Host -AsSecureString "Secret key"
   $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($key))
   Invoke-RestMethod -Method Post -UserAgent "jorapha-bootstrap" `
     -Uri "https://okniddsbpzjflpdgtyax.supabase.co/rest/v1/rpc/bootstrap_test_environment" `
     -Headers @{ apikey = $plain; Authorization = "Bearer $plain"; "Content-Profile" = "api" } `
     -ContentType "application/json" -Body '{"p_admin_email":"YOUR-EMAIL"}'
   Remove-Variable plain, key
   ```

   `-UserAgent` matters: Windows PowerShell 5.1 identifies itself as "Mozilla/5.0 …", and Supabase refuses a secret
   key from anything that looks like a browser ("Forbidden use of secret API key in browser"). The key was not
   exposed by that refusal; it was only sent to your own project.

   The answer is `{"environment":"test","platform_admin":"…"}`. Running it again changes nothing; it never creates a
   second administrator and it is refused on a production project.

   The setup only works through the dev project's own address; any other project answers `NOT_A_TEST_PROJECT`, so
   the production project can never be turned into a test environment. Your e-mail must be confirmed first.

3. Sign in again with your e-mail link, open **My account → Set or change my password** and choose a password
   (12 characters or more). Then sign in with the **Health staff** tab and set up two-step verification.

## 4. Open registration and give testers roles

As the administrator: **Admin → Test environment** (`/fr/admin/test`).

- **Open registration for testing** sets visibly SYNTHETIC rules (adult age 18, notice `SYNTHETIC-NOT-APPROVED-1`);
  every patient screen shows "Test settings". Close it the same way.
- **Give a tester a role:** the person signs up first, then you give them, for example, _Records reviewer_. Staff roles
  still require two-step verification. Facility roles need a facility (create and verify facilities through the
  directory and credentialing screens).

## What stays blocked on purpose

- Clinicians cannot be activated until clinical governance approves the professions (`decisions-needed.md` §1).
- CHW enrolment needs consent evidence, which cannot be uploaded yet.
- Vercel `main` deploys to production at `https://jo-rapha.vercel.app` because it talks to this test project
  (`TEST_PROJECT_REFS` in `scripts/release-content.mjs`, owner decision 2026-12-11). Any build pointing at another
  Supabase project, and every store build with `JORAPHA_RELEASE`, still stops until the emergency notice is approved.
