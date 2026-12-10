---
description: Start a playbook step (plan first, then build with tests)
---

Build the playbook step: $ARGUMENTS

1. Read CLAUDE.md, docs/build-status.md, the step in docs/JoRapha_Build_Playbook.md and the spec sections it names.
2. Check that every earlier step it depends on is done in docs/build-status.md; if not, stop and say so.
3. Create the branch `feat/<module>-<short-name>` from an up-to-date main.
4. Plan only: files to create or change, data model changes, risks, the acceptance tests, and every decision that
   belongs to the owner, counsel or clinical governance. Stop and wait for approval.
5. After approval: implement in small commits with tests; run `pnpm lint`, `pnpm typecheck`, `pnpm test`; push and
   run CI (`gh workflow run ci.yml --ref <branch>`) for pgTAP and Playwright.
6. Run /review, fix every BLOCKER, update docs/build-status.md, open the pull request. Never merge without the owner.
