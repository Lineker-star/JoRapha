# Clinical safety cases — run before each release

**For:** the person who signs off a release (with the clinical lead for the pilot). Technical Architecture §14 and
playbook 14.1 ask for scripted cases in six areas: identity mismatch, allergy display, wrong-patient prevention,
prescription attribution, urgent warning escalation and referral failure.

How to use it: confirm the automated evidence passed in CI for the release commit (all of it runs on every pull
request), then run the manual cases on the staging site and the test builds of the apps with synthetic accounts
only. Record date, build, tester, result and any finding in the table at the end. A failed case blocks the release
until it is fixed or the clinical lead accepts it in writing.

This document lists tests and steps; it does not set clinical wording. Emergency numbers, danger-sign texts and the
emergency notice come only from approved governance content (`docs/clinical/escalation.md` is still a draft).

## 1. Identity mismatch

Automated (CI): `supabase/tests/0013_patient_registration.test.sql` (near-identical record flagged and queued;
who may see candidates; merge and "not the same person" workflow; a caregiver's link request matches nobody wrongly
and reveals nothing), `0018_clinical_documentation.test.sql` (nothing recorded before identity is confirmed, with a
known method, kept with the record), `apps/web/e2e/registration.e2e.ts` ("a near-identical record is flagged for a
reviewer").

Manual:

- **1.1 Spelling variant.** Register a patient, then a second one with the same birth date and village and a
  one-letter change in the family name. Expected: flagged for review, or listed as a possible duplicate. Record which.
- **1.2 Swapped names.** Second registration with given and family names swapped. Expected as 1.1.
- **1.3 CHW enrolment.** On the CHW app, enrol a household member who already exists in that catchment, offline, then
  sync. Expected: the duplicate is found (search online first, or flagged after sync), never silently a second person.
- **1.4 Reviewer merge screen.** Open the flagged pair as a records reviewer; check both records are shown side by side
  with what differs, and that "not the same person" keeps both.

## 2. Allergy display

Automated (CI): `0018` (allergy recorded and listed in the chart), `0019_prescriptions_referrals.test.sql`
(prescribing against an allergy is stopped, same ingredient and allergen class flagged, override needs the allergies
acknowledged and a kept reason), `0027_pharmacy.test.sql` (the pharmacy sees the override),
`apps/web/e2e/clinical.e2e.ts` (the patient's own chart shows allergies or the honest "no record yet").

Manual:

- **2.1 First on screen.** As a clinician, open the chart of a patient with a penicillin allergy, on a 360 px phone
  and on a laptop. Expected: allergies are the first clinical section, readable without scrolling, also in the
  banner while writing a note or a prescription.
- **2.2 Nothing recorded.** Patient with no allergy entry. Expected: the chart says none are recorded and to ask the
  patient; it never says "no known allergies". (There is no stored "no known allergies" state yet; until the
  clinical lead decides one, "nothing recorded" must never read as "none".)
- **2.3 Prescribing against it.** Prescribe amoxicillin to the penicillin-allergic patient. Expected: stopped; the
  override needs each allergy ticked and a reason; the pharmacy and the printed prescription show the override.

## 3. Wrong-patient prevention

Automated (CI): `0018` (identity before writing; no upload into another patient's folder; caregiver with
`view_record` only), `0013` (caregiver and adult relative, withdrawn consent, children, age of majority),
`0042_caregiver_booking_visibility.test.sql`, `0019`, `0023_chw_visits.test.sql` (catchment), `0027`,
`apps/web/e2e/registration.e2e.ts`, `orders.e2e.ts`, `teleconsult.e2e.ts`, `apps/chw/src/lib/reference.test.ts`.

Manual:

- **3.1 Banner.** Open two patients' charts in two tabs with similar names. Expected: each page shows the patient's
  full name, age and JoRapha id in a banner that stays visible while scrolling and writing; the note form names the
  patient again before signing.
- **3.2 Confirm before writing.** Start a consultation. Expected: the identity check (method chosen) comes before any
  field can be saved.
- **3.3 Dependants.** Caregiver with two children: switch from child A to child B in the patient app and on the web,
  book for B. Expected: the screen names B everywhere; the booking is B's.
- **3.4 CHW visit.** On the CHW app, open household 1, then household 2, start a visit. Expected: the visit screen
  names household 2 and the member; after sync, the visit is on that member only.

## 4. Prescription attribution

Automated (CI): `0008_practitioner_credentialing.test.sql` (unverified, suspended or expired clinicians cannot open an
encounter), `0019` (only the encounter's clinician with two-step sign-in prescribes; never edited; cancelling needs a
reason; public check shows validity, prescriber, medicine and quantity and nothing about the patient; expiry after
90 days), `0027` (validation before dispensing, no more than prescribed, mistakes marked in error), `0018` (signed
notes never edited; amendments keep reason and link), `apps/web/src/lib/orders/rules.test.ts`,
`apps/web/e2e/orders.e2e.ts`.

Manual:

- **4.1 Printed prescription.** Print one. Expected: prescriber's name and registration, facility, date, verification
  code; the code checked on `/verify` names the same prescriber.
- **4.2 Suspended after writing.** Suspend the prescriber (admin) after the prescription is made. Expected: the
  public check still names the original prescriber and tells the pharmacy what applies (record what it shows).
- **4.3 Pharmacy journey.** As pharmacy staff, validate and dispense part of it, then the rest. Expected: each step
  names who did it; the total never exceeds the prescription.
- **4.4 Amendment author.** Amend a signed note. Expected: the history shows who amended, when and why.

## 5. Urgent warning escalation

Automated (CI): `apps/web/src/lib/assistant/danger.test.ts`, `gateway.test.ts`, `rules.test.ts`,
`tests/ai-eval/src/eval.test.ts` with `tests/ai-eval/cases/danger*.json` (the assistant never hides or clears a danger
sign, never diagnoses or reassures), `0031_ai_gateway.test.sql`, `packages/i18n/src/emergencyNotice.test.ts` (the
notice is shown exactly as approved and blocks a production release when incomplete), `0023` and
`0025_supervisor_queue.test.sql` (danger signs computed by the server, first in the supervisor's queue, never
approved without saying what was done), `packages/domain/src/visitForm.test.ts`, `apps/chw/src/lib/keptVisits.test.ts`.

Manual:

- **5.1 Not an emergency service.** Open messages and a call for an appointment. Expected: the approved "not an
  emergency service" text and where to go instead are visible before writing.
- **5.2 Assistant.** Tick a danger sign in the assistant (when switched on). Expected: only the approved emergency
  message; no other answer.
- **5.3 CHW escalation screen.** Record a visit with a danger sign on the CHW app, offline. Expected: the escalation
  screen shows at once (before sync) with the facility phone; after sync the supervisor sees it first.

## 6. Referral failure

Automated (CI): `0019` (unanswered 48 h, or 1 h for an emergency, alerts the referring clinician once and is audited;
expiry recorded and audited; only verified facilities; consent scope; steps in order; the patient and the receiving
facility are told), `apps/web/src/lib/orders/rules.test.ts` (forward only; only a clinician declines an urgent
referral; colours).

Manual:

- **6.1 Overdue.** Leave an urgent referral unanswered past its limit (staging clock or a seeded old referral).
  Expected: flagged in the referring clinician's outgoing list and in the facility's report.
- **6.2 Declined.** Decline it at the receiving facility. Expected: the referring clinician and the patient are told;
  the referral shows what to do next.
- **6.3 Expired.** Let a referral expire. Expected: its history says so, and the clinician can refer again.

## Known gaps to automate

The patient banner and "allergies first" on the clinician chart (2.1, 3.1); an end-to-end pharmacy journey (4.3);
prescribing refused for a clinician suspended after the encounter opened (4.2); the amending author asserted in
pgTAP (4.4); overdue and declined referrals in the user interface (6.1, 6.2); the "not an emergency service" text in
messages and calls (5.1); fuzzy duplicate matches and CHW enrolment duplicates (1.1–1.3).

## Record

| Date | Release / build | Tester | Cases run | Result | Findings |
| ---- | --------------- | ------ | --------- | ------ | -------- |
|      |                 |        |           |        |          |
