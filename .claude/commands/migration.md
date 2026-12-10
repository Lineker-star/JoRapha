---
description: Write a new database migration with its pgTAP tests
---

Write a migration for: $ARGUMENTS

1. Read supabase/CLAUDE.md and the latest migrations. Use the next free number; never edit a migration on main.
2. Forced RLS on every new table, minimal grants, `api.*` definer functions with `search_path = ''` and `auth.uid()`
   checks, revoke from public/anon before granting, audit with fixed reasons.
3. Add a pgTAP file: allowed AND denied cases for every policy and function, idempotent retries for offline writes.
   Set the plan to the exact number of assertions; do not rely on seed.sql defaults.
4. Run the rls-auditor subagent on the migration and fix its findings.
