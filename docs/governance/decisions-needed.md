# Decisions needed from clinical governance

**For:** the clinical lead and the clinical governance group. **Status on 1 December 2026:** nothing below is approved.

JoRapha's software does not make clinical rules. Where a rule is missing, the software blocks the action. This page
lists what is blocked and what we need from you. For each decision, please give us the answer, who approved it and
the date. We record these with the rule in the software.

| #   | Decision                               | What happens until you decide                                              | Needed before                  |
| --- | -------------------------------------- | -------------------------------------------------------------------------- | ------------------------------ |
| 1   | Roles each profession may hold         | No clinician can be activated or given a new role                          | Any real clinician             |
| 2   | Emergency notice, French and English   | No notice is shown, so web and patient-app production releases are blocked | Any public or real patient use |
| 3   | Reinstatement                          | Suspended or expired clinicians cannot return                              | The first suspension or expiry |
| 4   | Matching registration numbers          | A number held by a verified clinician blocks anyone else using it          | The first genuine match        |
| 5   | Official list of professional councils | Applicants type the council's name themselves                              | Deciding number 4              |
| 6   | Rules for safety removals              | One platform administrator can remove, check and restore a place           | Any public or real patient use |
| 7   | Patient registration and caregivers    | Registration, CHW enrolment and access to children's records stay closed   | Any real patient               |
| 8   | Access history and break-glass review  | Platform administrators review break-glass; service events are not shown   | Any real patient               |

## 1. Roles each profession may hold

JoRapha has four roles: doctor, nurse, midwife and consultant. Before activation, a
reviewer must open the verified documents again, confirm them, name an official source, and record the profession. Each record
is kept. The software then allows only the roles you approved for that profession. This applies to activation, invitations
from facilities and every other way of adding a role.

Please send us:

- the list of professions, with their names in French and English;
- the roles each profession may hold;
- who may be a "consultant", and what evidence is needed;
- what should happen to existing roles if you later withdraw an approval (today, they stay active);
- which evidence and official source prove each profession, and whether a second reviewer must agree;
- how to correct a wrong profession after activation, and what then happens to existing roles and past care (today, the
  only option is suspension, which cannot be reversed);
- what to do if someone has several professions (today, only the latest record counts);
- whether any roles have other conditions, such as supervision or limits on certain services.

## 2. Emergency notice

The facility directory tells people to call before they travel. In an emergency, that could cause delay. JoRapha is
not an emergency service.

Please send us approved text in French and English, with a version number, who approved it and the date. If you want
to include phone numbers, please check that each one works in the East, Adamawa and North regions. The notice appears
above the search on the web and in the app, including offline. Production builds on Vercel and EAS are blocked
automatically until then. For other kinds of release, the team must run the same check. The software does not add or change any wording.

## 3. Reinstatement

Please decide, for each case below:

- **A clinician was suspended.** Who may reinstate them, what evidence is needed, and must a second person agree?
- **A registration expired.** Can the clinician renew late? What is checked, and is there a time limit?
- **A facility's access for a clinician was suspended.** Who may restore it: the facility, JoRapha or both?
- **After reinstatement:** must facilities confirm each role again? What happens to care relationships that have not
  ended?

## 4. Matching registration numbers

A registration number held by a verified clinician cannot be approved for anyone else, whatever the council is
called. Reviewers cannot override this. It prevents one registration from being used by two people. It also stops a
genuine applicant if two councils use the same number.

The software also blocks a number if its holder is suspended or expired, or if someone else has an open or previously
verified claim with the same council. For other matches, one reviewer can approve after writing an explanation. An
applicant cannot correct a mistyped number.

Please decide:

- whether one reviewer's explanation is enough for those other matches;
- how an applicant can correct a mistyped number;
- whether different councils can issue the same number;
- how a genuine match is confirmed, what evidence is needed, and whether two reviewers must agree;
- what to do if a number was used dishonestly, and who must be told.

Two related decisions:

- **Wrong person:** how to correct a clinician record linked to the wrong person (today, this link cannot be changed).
- **False virus alert:** who may release a document that was blocked by mistake, and after which checks (today,
  nobody can).

## 5. Official list of professional councils

Please send us the official name of each council, its short name, the professions it registers, its number format if
it has one, and how our reviewers can check its register. We can then replace the typed name with a list.

## 6. Safety removals from the facility directory

The product owner has decided that safety removals must reach phones even while list updates are stopped, and that
large drops send an alert but never block an update. Today, one platform administrator can remove a place. One can
also record the new check and restore it, and this can be the same person. The new check must be dated after the
removal, but **any** check of the details counts, even a routine phone call that does not cover the safety problem.

Please decide:

- what counts as a safety reason, and who may remove a place, including when they are absent;
- which check is needed before a place is restored, and whether it must cover the reason for the removal;
- whether a second person must restore a place;
- what patients, referring staff and the facility must be told. Phones that stay offline cannot be told, and can show
  their saved list for up to 60 days;
- when to check the organization's other sites, duplicates and new entries for the same place;
- who checks the alerts, and how quickly. They appear only inside JoRapha.

For large drops, the product owner still has to confirm the limit. The software currently alerts when at least half of
the places, and at least 5, leave the list compared with the last 24 to 48 hours. It does not alert for 8 to 4 places,
or when one town loses all of its places but the total does not fall enough.

## 7. Patient registration, caregivers and consent (Step 2.2)

The product owner approved the plan on 2 December 2026. These rules still need counsel, clinical governance or the
privacy review. Until each one is decided, the software keeps the safe default shown.

**Counsel**

- The approved privacy notice (French and English). Every section now says FOR LEGAL REVIEW. Without an approved
  version number, nobody can register.
- The age at which a person is an adult, and the minimum age for an own account. Without it, no parent or guardian can
  see a child's record.
- The evidence accepted for parenthood, guardianship and legal authority over an adult, and how long legal authority
  lasts (the software allows at most 12 months).
- The legal basis codes for consent, and whether signed permission can replace an adult's own approval.
- What happens to guardian access when a child becomes an adult (today it simply ends).

**Clinical governance**

- The full merge rules. Today two records reviewers must agree, and a merge is refused when either record has clinical
  data or when the record merged away has its own account.
- Whether a clinician may finish notes for care already given after the patient withdraws consent (today: no).
- Emergency access (break-glass) without consent: it still works, for 60 minutes (playbook Step 1.3), with a reason, an
  audit record and a review by a platform administrator.
- The identity checks before an assisted record is linked to an account (a merge by two reviewers).

**Privacy review**

- Who may be a records reviewer, and how often their work is checked.
- How long registration, consent and audit records are kept, and the names of people who applied for a facility (0051),
  also when the application was refused or withdrawn. Today: no limit.
- Evidence files: they need the same virus scanning and quarantine as clinician documents, and hosted uploads are still
  closed. Until then, reviewers record only that they saw an original in person, and CHW enrolment that needs
  consent evidence cannot be completed on a hosted project.
- National ID numbers are not collected until counsel, the official ID types and a key management process are ready.

## 8. Access history and emergency access review (Step 1.3)

- Who reviews break-glass uses, and how quickly. Today: any platform administrator with two-step verification, who
  sees the reason, the clinician, the facility and the patient's JoRapha ID only.
- Which platform service events (no person behind them) patients must see in "Who used my record". Today: none.
- The read purposes clinicians choose from. Today: care and emergency.

## 9. Health content in four languages (Step 5.5)

- The texts and recordings themselves. None exists in the app: the team does not write health content.
- Who reviews it. Today: any clinician with a verified, valid registration and two-step sign-in who did not add the item.
  The reviewer confirms that they read or heard all of it and understand the language, and this is recorded. Decide
  whether only named reviewers may do this, above all for Fulfulde and Gbaya.
- The emergency notice in Fulfulde and Gbaya, as text and as a recording. Today it is in French and English only.
- How long a phone may show a saved pack without checking again. Today: 30 days (phone download is not built yet).
- How long an approval lasts. Today the reviewer chooses the date; an expired item is no longer shown.

## 10. AI assistant (Step 6.1) — switched off until these are decided

The assistant is built but off. It gives information only: how to use JoRapha, education from approved content, how to
prepare a consultation, and (separate switch) what a prescription says. Please decide:

- **Scope:** are these four tasks right, and is the list of refused requests complete (dose, choice or change of medicine,
  diagnosis, "is it serious", "can I wait")?
- **Danger signs:** the list in `supabase/functions/ai-gateway/danger.ts`, in French and English, was written by the
  software team. It must be reviewed and signed clinically. It is wide on purpose: "no chest pain" also shows the
  emergency message. It covers common mistakes and a few words of Pidgin, not Fulfulde or Gbaya. The phrases it is tested
  with are in `apps/web/src/lib/assistant/danger.test.ts`; please add those you hear.
- **The sentence shown with every refusal:** "If the person is getting worse or has a sign of danger, do not wait: go to the
  nearest health facility now." Please approve or replace it.
- **Rules given to the model:** version 1 is a draft on the page "AI assistant". A clinician with a verified, valid
  registration approves it with the decision reference.
- **Emergency message:** the assistant shows the platform's emergency notice. It still needs your approved text and number.
- **Support for a person who speaks of self-harm or violence:** today they see the same emergency notice. Is there a local
  service to show?
- **Stopping it:** any platform administrator or clinical reviewer can stop it at once, with a reason. Only an
  administrator can start it, and never the person who approved the rules. After a stop by a clinical reviewer, a
  reviewer must release it first. Approving new rules also stops it. Who is on call to do this, and after which events?
- **Evaluation:** results of Step 6.2 to sign before use.
- **Counsel:** provider terms and the transfer to the United States (ADR-010), and the wording shown to patients.

## 11. Support requests and incidents

- **Who looks into a complaint about care, a facility or a clinician.** Today platform administrators read them; they may
  have no clinical role. A complaint about an administrator can be read by that same administrator,
  who can also hide a message in it (this is audited).
- **Incidents:** response times by severity, who is on call, when a notice is repeated, and the person to call when there
  is no other administrator. Notices are only inside the app for now.
- **Who may report an incident.** Today only the platform team. Clinicians, community health workers, laboratories and
  pharmacies have no direct way.
- **Health information typed by mistake.** An administrator can hide a message or a subject, with a reason; the original
  stays in the database. The title and entries of an incident cannot be hidden yet. Decide who may see originals, how long requests and incidents are
  kept, and when text must be erased.
- **Wording to approve** (written by the software team): the sentence saying that the team gives no medical advice, the
  instruction to staff when a person describes an emergency or harm, and the hint for complaints about care. A ready-made
  reply for emergencies would help.
- **Another way to reach you** for people who cannot sign in or whose account is suspended.

## 12. Facility details (facility profile)

- **What counts as a check.** Today an administrator approves new details after a phone call, a site visit, or on the
  facility's word alone ("declared by the facility"); patients see the source. Decide whether a new address or phone may
  ever be published on the facility's word alone.
- **New hours without a new check.** An administrator may approve opening hours alone, as declared by the facility, without
  checking the other details again. Decide whether that is enough.
- **Services and prices** are still changed by the JoRapha team only, through support. Decide whether facilities may
  propose them too.
- **Repeated confirmations.** A facility's confirmation of unchanged details, accepted on its word, renews the check for
  180 days, so a place can stay listed for years after one real call. Decide whether a call or a visit is needed at
  least every 360 days.
- **The 180-day check** (owner decision, 2026-12-01): facility admins are now told 30 days before it ends. Decide whether
  someone at JoRapha must also call facilities that do not answer.

## 13. Audit review

- **Typed reasons.** Reasons people type (emergency access, consent withdrawal, admin changes) can hold health details.
  The audit review shows only that a reason was typed; emergency-access reasons stay in the emergency-access review.
  Decide who may read typed reasons, and whether reading one must itself be recorded.
- **What the patient sees.** A review filtered on one patient shows in that patient's access history as "looked at the
  list of who used your record"; every page and filter change adds a line. A review without a patient filter is not
  shown to the patients it lists. Decide both, and approve the patient-facing wording.
- **Events without a patient.** Some events (refused reads, list views, some support reads) are recorded without a
  patient, so a patient filter does not find them. Decide whether those events must carry the patient.
- **Direct reading of the trail.** Platform admins with two-step sign-in can also read the audit table directly (0011);
  that rule does not check that the account is still active. A later change should align it with the audit review.

## 14. Activity reports

- **The threshold.** Counts from 1 to 4 are hidden, and a total is rounded to 10 when a month is hidden. Decide whether
  5 is the right threshold for the pilot, and whether some lines (danger signs) need a higher one.
- **Combining reports.** Suppression works within one report. A platform admin can compare a facility's report with
  the platform's and sometimes work out a hidden number. Decide whether that is acceptable for platform admins, and
  what must change before any report is shared outside JoRapha (ministry, partners, research).
- **Lines inside other lines.** Remote visits are part of visits completed, and danger-sign visits part of community
  visits. A month of the part is hidden when the difference with the whole is from 1 to 4. Decide whether the
  danger-sign line should have a higher threshold, and how clinical leads use it (it does not say whether the person
  was seen).
- **Who sees what.** Facility admins see their own facility; platform admins see all facilities. Decide whether
  district or regional health teams should get a report, and on what agreement.

## How to send your decisions

Send the signed decision to the product owner. Each one becomes a reviewed software change that names the approval.
Please do not include real patients' or clinicians' details.
