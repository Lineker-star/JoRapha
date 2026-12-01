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

## How to send your decisions

Send the signed decision to the product owner. Each one becomes a reviewed software change that names the approval.
Please do not include real patients' or clinicians' details.
