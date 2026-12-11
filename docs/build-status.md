# JoRapha — build status against the playbook

**Updated:** 11 December 2026. **Plan:** `docs/JoRapha_Build_Playbook.md` (identical to the uploaded "Build Playbook
(Architect, DevOps & Security Guide)"). Update this file at the end of every step.

## Where we are

| Phase                                    | Status                        | What is left                                                                                                                                                                                                 |
| ---------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 — Foundation                           | **Done**                      | —                                                                                                                                                                                                            |
| 1 — Data core, security, offline spike   | **Built, gate not passed**    | Spike tests on a real low-cost phone (owner)                                                                                                                                                                 |
| 2 — Identity, consent, providers, places | **Built, gate not passed**    | Map inside the patient app and the 300 ms check (2.4); consent-evidence upload before CHW enrolment opens; exit gate on staging (owner)                                                                      |
| 2.5 — Mobile web and installable apps    | **Mostly built** (added step) | PWA (manifest, icons, service worker for public files only, offline page, install button), phone menu in the patient area, Android .apk pipeline and download, app icons. Left: iOS (needs an Apple account) |
| 3 — Clinical MVP                         | **Started**                   | 3.1 database (#42) and web screens (#44); new web design (#43); 3.3 documentation and chart (#45); 3.4 prescriptions and referrals (#46); next 3.2, 3.5                                                      |
| 4 — Offline engine and CHW app           | Not started                   | Spike exists (households only)                                                                                                                                                                               |
| 5 — Ecosystem integrations               | Not started                   | Needs partner decisions (ADR-008, ADR-009)                                                                                                                                                                   |
| 6 — AI assistant                         | Not started                   | Needs Clinical Governance approval                                                                                                                                                                           |
| Security track, DevOps, testing (§12–14) | Partly                        | Threat models, staging pipeline, Sentry, backups, RTM, Maestro                                                                                                                                               |

**Resume at:** the catch-up prompts C1–C4 below (pull requests #29 and #27 are merged), then the Phase 2 exit gate,
then **Step 3.1** with the approved decisions at the end of this file.

## Step by step

| Step    | Playbook item                                 | Status                | Evidence / notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------- | --------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0.1     | Monorepo scaffold                             | Done                  | pnpm + Turborepo, `apps/web`, `apps/patient`, `apps/chw`, six packages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 0.2     | Supabase wiring                               | Done                  | `supabase/config.toml`, 0001 extensions and schemas, `seed.sql` synthetic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 0.3     | CI and repository protection                  | Done                  | `ci.yml` (lint, types, tests, pgTAP, Playwright, Gitleaks, Semgrep, osv), CodeQL, Dependabot, lefthook, CODEOWNERS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 0.4     | ADR-001…010                                   | Done                  | `docs/adr/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| §4.1    | AI context files                              | Done                  | `CLAUDE.md`, `supabase/CLAUDE.md`, app `CLAUDE.md`, `.claude/agents`, `.claude/commands`, `.cursor/rules`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 1.1     | ERD                                           | Done                  | `docs/design/erd.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 1.2     | Foundation migrations, RLS, roles, token hook | Done                  | 0005–0014, pgTAP 0001–0005                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1.3     | Audit trail and access history                | Done                  | Append-only audit; api.my_access_history and "Who used my record"; logged chart reads (api.get_patient_summary); break-glass 60 min with a review queue (/admin/break-glass); migration 0026                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1.4     | Offline spike (go/no-go)                      | **Partial**           | Built, fault tests run on an emulator. Real low-cost phone tests and the GO decision still open (owner)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2.1     | Authentication and sessions                   | Done                  | Web, patient app, CHW app; MFA for staff; Turnstile; device revocation in `sync-ingest`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2.2     | Registration, assisted enrolment, consent     | **Done (web + apps)** | Database, web, pgTAP, Playwright (#27). Patient app: "My record" (register, consent, contacts, child, caregiver requests). CHW app: duplicate search online; enrolment shown as closed until consent-evidence upload exists                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2.3     | Provider onboarding and verification          | Done                  | 0018–0021, `/apply`, `/admin/verification`, `/facility/staff`; approved role list empty until governance decides                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2.4     | Facility directory                            | **Done (web map)**    | Search, offline copy, safety removals, MapLibre map on demand on the web (0027). Left: map inside the patient app (native module, needs an EAS build) and the 300 ms measurement on the hosted project                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3.1     | Availability, booking, reminders              | **Partial**           | Database: migration 0028, pgTAP 0017 (85), race test in CI (#42). Web: patient booking and My appointments, clinician schedule and availability, facility approvals and schedule (#44). Next: date of birth on the clinician schedule (needs a migration), then the patient app with offline requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 3.3     | Encounter documentation and chart             | **Done (web)**        | Migration 0029 (governed code lists, coded append-only entries, draft → signed notes, amendments, identity check, audited chart), pgTAP 0018 (83). Web: /clinician/consultations and the consultation screen (patient banner, allergies pinned in red, identity check first, notes and corrections with history), /patient/health in plain words (#45). Not yet: file uploads (wait for the malware scanner, like credential uploads); code lists need clinical governance approval                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 3.4     | Prescriptions and referrals                   | **Done (web)**        | Migration 0030 (prescriptions from the medicines list with allergy check and override reason, random verification code, public check; referral state machine with history, notices, consent, alerts by urgency and expiry), pgTAP 0019 (122). Web: prescribe and refer from the consultation, printable prescription with QR code, public /verify, /clinician/referrals, /facility/referrals with the open-referrals report, prescriptions and referrals in My health record (#46)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 3.2     | Teleconsultation and secure messaging         | **Done (web)**        | Migration 0031 (who may join and when, join log, append-only message thread per appointment with Realtime, attachments behind the malware-scanner gate, clinician queue), pgTAP 0020, Edge Function `livekit-token` (HS256 token for one room, 2 h, no recording), web call room (audio-only on weak networks, switch to audio, continue by chat, quality, reconnect), messages with the permanent safety banner, waiting room. Left: LiveKit Cloud account and secrets (owner), call and messages in the patient app, national escalation numbers (`docs/clinical/escalation.md`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 3.5     | Clinician consultation screen                 | **Done (web)**        | No wireframe file exists (docs/design/journeys/clinician-consultation.png): checked against the prompt instead. Patient banner with allergies pinned on top, identity check before recording, chart, notes, entries, prescriptions, referrals (3.3, 3.4), plus a call and messages panel for remote consultations from the existing api.clinician_appointments (no new SQL). Loading, empty and error states. Journey wireframes still owed by the owner.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 4.1     | Production sync-ingest protocol               | **Done (server)**     | Migration 0032 (api.sync_batch: per-operation savepoints, accepted/duplicate/rejected/conflict with remedy keys, households, patient profile with field-level merge and identity changes to records review, appointment requests through booking), pgTAP 0021, sync-ingest protocol v2 (v1 kept for the current CHW app), packages/sync protocol client (batches of 100 ops/1 MB, backoff, state mapping), docs/design/sync-protocol.md. Left: attachments (malware scanner), CHW visit entities (4.3).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 4.2     | Client sync layer and sync-state UX           | **Done (code)**       | CHW app on protocol v2 (#53): unanswered operations stay pending, conflict copies kept encrypted for 30 days and blocking sign-out, back-off 5 s → 15 min, v1→v2 continuity (0033). This step: shared badge/last-synced/retention rules in packages/sync; CHW app lock with the phone PIN or fingerprint at start and after 5 min away (fails closed without a screen lock); Sync now and sync on return to the app; patient app keeps an encrypted 30-day copy of the own record and dependants, shown with its date when offline and erased at sign-out. Left: real-phone acceptance test (owner, docs/ops/phone-test-checklist.md), Maestro automation, offline writes in the patient app with its booking screens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 4.3     | The CHW app                                   | **Partial**           | Database (0034, pgTAP 0023): versioned visit forms and activity types usable only after a recorded governance approval (starter form household_screening v1 is DRAFT), CHW activities assigned by the supervisor, append-only visits through sync (entity visit) with answers checked against the form and danger signs computed on the server, supervisor overview with sync health, review queue (danger signs first) and review with every decision kept, api.chw_reference for the app (forms, activities, facility phone with its last update, own review states; PowerSync publication NOT widened: health data stays out of the spike replication role). CHW app: visits from the approved form (only its fields), danger signs found on the phone with the same rules as the server (packages/domain visitForm) and the escalation screen with the facility phone and its date before saving, referral request, health advice after saving, today count, forms refreshed online and kept encrypted, visits queued insert-only through sync v2; CHW test build in the Android workflow. Left: supervisor web screens, docs/perf/chw.md (owner measurement on the reference phone), clinical governance approval of the forms. |
| 4.4–6.2 | Everything after                              | Not started           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Waiting for the owner (not code)

- Real-phone offline tests (Step 1.4) and the GO / NO-GO decision for ADR-002 (`docs/ops/phone-test-checklist.md`).
- A staging Supabase project and the Phase 2 exit gate: "patient registers", "CHW enrols a patient without a phone"
  and "doctor applies → verified → active" on staging.
- Journey wireframes in `docs/design/journeys/` (playbook Phase 2 "Before you prompt"; needed for Step 3.5).
- Counsel, clinical governance and the privacy review: `docs/governance/decisions-needed.md` (sections 1–7).
- Open Dependabot pull requests #19, #20 and #28.

## How to use the prompts with Cursor

Cursor reads `.cursor/rules/` automatically. Paste one prompt per new chat, on a new branch, and let it plan first.
Cursor cannot run the database tests: push the branch and check CI (pgTAP and Playwright run there). Before the
pull request, ask Cursor to apply `.cursor/rules/90-review-checklist.mdc` to the diff.

## Catch-up prompts (gaps in steps already started)

### C1 — Step 1.3 remainder: my access history and break-glass review

```text
CONTEXT
Read CLAUDE.md, docs/build-status.md, docs/specs/Technical_Architecture.md (audit), supabase/CLAUDE.md, migrations
0011, 0014, 0018 and 0023 (break-glass, audit, consent).

GOAL
A patient can see who accessed their record, and every break-glass access is reviewed (playbook Step 1.3).

REQUIREMENTS
- api.my_access_history(p_limit, p_before): for the caller's own patient record (and dependants they are an effective
  caregiver of), returns when, who (display name and role, never another patient's identity) and the purpose, from
  audit.audit_event. Exclude platform-internal service events (mark the exclusion list FOR LEGAL REVIEW).
- A break-glass review queue for clinical governance: list of break-glass care relationships with reason, clinician,
  facility, start and end; a reviewer records "appropriate" or "needs follow-up" with a note; audited. The 2-hour
  window stays as approved (the playbook says 60 minutes: note the difference in docs/governance/decisions-needed.md).
- Patient web page "Who saw my record" in the patient area; FR/EN.

CONSTRAINTS
New migration only. No change to existing audit rows. No health data in the history beyond purpose codes.

ACCEPTANCE TESTS
pgTAP: a patient sees their own history and not another patient's; a caregiver sees a dependant's; platform_support
sees nothing; a reviewer records a review; a non-reviewer cannot. Playwright: the page lists a break-glass access.

PROCESS
Plan first and wait for approval. Then implement, run lint/typecheck/tests, push, read CI, and summarize.
```

### C2 — Step 2.2 app screens: registration in the patient app, enrolment in the CHW app

```text
CONTEXT
Read CLAUDE.md, apps/patient/CLAUDE.md, apps/chw/CLAUDE.md, migration 0023 (api.register_patient,
api.register_dependant, api.request_caregiver_access, api.answer_caregiver_request, api.enrol_patient,
api.find_possible_duplicates, api.my_care_links) and the web versions in apps/web/src/lib/registration and
apps/web/src/components/registration.

GOAL
Patients register and manage their record, dependants and access requests in the patient app; CHWs enrol a person
without a phone in the CHW app (online only in Step 2.2).

REQUIREMENTS
- Patient app: registration (privacy notice link and version), JoRapha ID, contact details, correction request,
  sharing with clinicians on/off, emergency contacts, add a child, ask an adult for access, answer requests, end
  access. Same database functions as the web; client UUID + idempotency key created once and kept for retries.
- CHW app: search possible duplicates in the catchment first, then enrol into a household with identity
  confirmation method and authorization basis. Online only: if offline, say clearly that nothing is saved.
  Consent evidence: show that enrolment is closed until evidence upload exists (registration_policy switch).
- Registration closed on hosted projects: show the "not open yet" message when the policy says so.
- Birth dates shown at their precision; FR/EN strings in packages/i18n ({{name}} placeholders).

CONSTRAINTS
No new database changes unless a missing function is found (then a new migration with pgTAP). No service_role.

ACCEPTANCE TESTS
Vitest for the form logic and error mapping; a phone-test checklist entry for each flow; the four Step 2.2
acceptance cases still pass in CI.

PROCESS
Plan first and wait for approval. Then implement, run lint/typecheck/tests, push, read CI, and summarize.
```

### C3 — Step 2.4 remainder: map view

```text
CONTEXT
Read CLAUDE.md, migration 0022 (api.nearby_facilities, api.directory_snapshot, safety removals),
apps/web/src/app/[locale]/directory and apps/patient/src/screens/DirectoryScreen.tsx.

GOAL
Patients can open a map of the facilities they found, online, without changing the list-first design.

REQUIREMENTS
- Web: maplibre-gl with OpenStreetMap tiles (attribution shown), opened on demand from the list; the same filters;
  no position stored in the URL; removed places never shown.
- Patient app: @maplibre/maplibre-react-native, on demand only; offline shows the list with its date (no tiles needed).
- Measure api.nearby_facilities on the seed data and record the result (target < 300 ms) in docs/perf/directory.md.

CONSTRAINTS
Keep the list as the default for low-end devices. Exact versions pinned; respect minimumReleaseAge.

ACCEPTANCE TESTS
Playwright: the map opens from the list and shows the seeded towns; a removed place is absent.

PROCESS
Plan first and wait for approval. Then implement, run lint/typecheck/tests, push, read CI, and summarize.
```

### C4 — Step 2.5 (added): mobile web shell and installable Android and iOS apps

```text
CONTEXT
Read CLAUDE.md, docs/build-status.md, apps/web (layout, areas), apps/patient/app.config.ts, apps/chw/eas.json and
.github/workflows (CHW production build).

GOAL
The web app feels like a native app on a phone and can be installed (PWA); both Expo apps can be built and installed
on Android and iOS through EAS.

REQUIREMENTS
- Web PWA: web manifest (FR/EN name, icons, theme colour, standalone display), an offline page, a service worker that
  caches only the app shell and public assets (never personal or health data), an install prompt in the patient area.
- Mobile layout: bottom navigation bar on small screens for the patient area, safe-area insets, 48 px touch targets,
  no horizontal scroll at 360 px; desktop keeps the current layout.
- Patient app: eas.json with development, preview and production profiles like apps/chw; a manual production-build
  workflow like the CHW one; app icons and splash screens.
- docs/ops/mobile-release.md: how to build, sign and distribute (Play internal testing, TestFlight), and which
  Apple/Google accounts and credentials the owner must create (never commit them).

CONSTRAINTS
No push notifications yet (ADR-004 review pending). Secrets only in EAS/GitHub secrets.

ACCEPTANCE TESTS
Lighthouse PWA "installable" passes on the web build; Playwright at 360 px wide: no horizontal scroll on the patient
pages; `eas build --profile preview --platform android` configuration validates (dry run documented).

PROCESS
Plan first and wait for approval. Then implement, run lint/typecheck/tests, push, read CI, and summarize.
```

## Step 3.3 — open points for clinical governance

- The starter code lists in migration 0029 (ICD-10 subset, essential medicines, allergens, observations with plausible ranges, vaccines, document types) are marked DRAFT and must be approved before real use.
- Any treating clinician of the patient can correct or mark in error another clinician's entry or signed note (with reason, author and history kept). Confirm this is wanted, or limit it to the author.
- Late documentation is allowed for 24 hours after the end of an encounter.
- Clinical documents (lab reports, letters) cannot be uploaded until the upload malware scanner is approved (same rule as credential documents).

## Step 4.3 — open points for clinical governance

- The starter form household_screening v1 is DRAFT: which danger-sign questions are required (and when), linking danger signs to a household member rather than the household, the MUAC cut-off (115 mm inclusive?) and age range, completeness against national iCCM and maternal guidance, and whether the free-text note stays (CHW scope: no diagnosis or medicine).
- Supervision is organization-wide (any chw_supervisor of the organization); restrict to assigned supervisors if needed.
- Escalation numbers in docs/clinical/escalation.md are still TBC; the app shows the facility phone with its last update and a fallback instruction.

## Step 3.2 — open points for clinical governance

- The call window (from 15 minutes before the start to 30 minutes after the end) and the message window (72 hours after the consultation) are DRAFT values.
- Caregivers need the `view_record` scope to join a call or read messages. Confirm, or allow a narrower scope.
- National and regional emergency numbers for the safety banner: `docs/clinical/escalation.md` (only the facility's own number is shown until then).
- Attachments stay closed until the malware scanner is approved (same gate as credential documents).
- What a chat-channel appointment is: the thread is the consultation itself there, while for video/audio it is the asynchronous channel (Module 03 separation).
- Expected response time for messages (today: "read around the appointment time"); messaging opens as soon as an appointment is confirmed.
- A separate caregiver scope for communicating (calls, messages) instead of reusing view_record.
- A way to mark a message sent to the wrong thread or in error (RULE-04 style amendment); today messages cannot be changed.
- Later, technical: remove participants from the LiveKit room when an appointment is cancelled or a role ends (LiveKit server API); clean up uploaded files never attached to a message; queue presence from LiveKit webhooks instead of the join time; scanner must check file bytes, not only the declared type.
- LiveKit Cloud is a processor (ADR-004): no names, ids or health data go to it; room and participant names are derived from ids. The data-processing review must approve it before real use.

## Step 3.4 — open points for clinical governance

- DRAFT content in migration 0030: the allergen → medicine list; the matching of allergies recorded against a medicine
  (same medicine, same first ingredient word, and the medicine's allergen classes); the 90-day prescription validity;
  the alert delays when a referral is not accepted (emergency 1 h, urgent 4 h, routine 48 h); the 30-day referral
  expiry, also for emergencies.
- Overriding an allergy needs a reason and the list of allergies the clinician was shown. Confirm the wording.
- The public check shows validity, status, prescriber, date, medicine and quantity (to catch a code copied onto a
  forged paper), never the patient. It does not record dispensing, so one paper can be filled several times within
  its validity (dispensing comes with the pharmacy step), and it stays valid when the prescriber is later suspended.
- A prescription can be cancelled by its prescriber or by another clinician treating the patient at the same facility;
  the patient and caregivers are notified. Prescribing scope is the same for every profession that may hold the
  clinician role; dose and frequency are free text (no dose × days check, no weight prompt for children).
- Facility admins see the reason, not the clinical summary or the outcome, and cannot decline an urgent or emergency
  referral (only a clinician of the receiving facility can). "Appointment arranged" carries no date yet.
- The patient-facing urgency wording and the "not an emergency service" notice are DRAFT text for approval in both
  languages.
- The receiving facility does not get access to the patient's chart. A wrong outcome has no amendment path yet
  (RULE-04); a clinician may refer to their own facility. A `cancelled` state (withdrawn by the referrer) was added.
- Notices are queued in the outbox (ids only) but nothing delivers them yet; only facility admins are told of a new
  referral; one notice per person per referral per day.

## Step 3.1 — open points from the #44 reviews

- Clinician schedule shows only the patient's name: add the date of birth before check-in (`api.clinician_appointments`
  needs a new column, so a migration) and show when a caregiver booked.
- Caregivers whose link allows booking but not viewing the record cannot book on the web (`my_care_links` returns no
  patient id for them). Owner to confirm whether that is intended.
- The "not an emergency service" wording and whether a local emergency number belongs in it need clinical governance
  sign-off as approved, versioned content (`docs/governance/decisions-needed.md`).
- Staff steps (confirm, decline, check-in…) carry no idempotency key: fine online, but a retry after a lost answer shows
  "no longer waiting". Treat "already done" as success before these steps go offline in the apps (OFF-004).

## Step 3.1 — decisions already approved by the owner (1 December 2026)

Paste these with the playbook's Step 3.1 prompt, as an extra "APPROVED DECISIONS" section:

1. The clinician confirms every booking; a request holds the slot.
2. A hold lasts up to 24 h and ends at the latest 1 h before the start, then is cancelled as "not answered" and the
   patient is notified. Patients book at least 2 h ahead and have at most 3 unanswered requests.
3. Video, audio and chat are free until ADR-009; in-person may show a price paid at the facility; each appointment
   keeps the price the patient accepted.
4. Clinicians publish availability; a facility admin approves before patients see it, and again if price, place or
   channel changes.
5. Before confirming, the clinician sees only the patient's name. Record access needs a confirmed appointment, from
   24 h before to 24 h after its planned end, ended at once by a cancellation or no-show (clinical governance and the
   privacy review must approve these times before real use). Booking is not consent: Step 2.2 consent checks apply.
6. A clinician who can no longer practise or whose role ends: stop new bookings, cancel upcoming appointments not
   started, notify patients without the reason.
7. A place removed for safety: stop new bookings, cancel in-person appointments not started, notify patients and the
   facility; video, audio and chat may continue (clinical governance must approve before real use).
8. After a consultation starts: no cancellation or no-show; it ends as completed. No-show only for confirmed
   patients who never checked in, after the start time.
9. Push is built for Expo Push but stays off until the ADR-004 privacy and hosting reviews approve it, the Apple and
   Google credentials exist and the owner approves again; until then reminders appear only inside JoRapha. Push text
   is only "You have a new message in JoRapha" (FR/EN); SMS prepared but off.
10. Offline requests: patient app only, encrypted per account, sent through `sync-ingest` only while the app is open
    and unlocked; "Request pending – not yet sent" before the first attempt, "Not confirmed as received" after a lost
    answer, retried with the same key; saved slots usable for 7 days with their date.
