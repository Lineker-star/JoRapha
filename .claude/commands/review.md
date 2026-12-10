---
description: Run the reviewer subagents on this branch
---

Use the security-reviewer and clinical-safety-reviewer subagents to review the diff on this branch against main
(`git diff main...HEAD`). Also run the rls-auditor if `supabase/` changed, and the offline-sync-reviewer if
`packages/sync`, `apps/chw`, `apps/patient` offline code or `supabase/functions/sync-ingest` changed. Report findings
as BLOCKER / SHOULD-FIX / NOTE with file and line. Fix every BLOCKER, then ask the reviewers to re-check their items.
