# Scenario 4 — app killed mid-batch

**Expected:** a batch interrupted after the server applied it is resent on the next start and answered "duplicate":
the records exist once and are shown as synced.

**Steps:** offline, create 20 households → go online and tap "Sync now" → within 1 second swipe the app away from the
recent apps (or Settings → Apps → JoRapha ASC → Force stop) → reopen, unlock → wait.

**Pass:** 20 households on the server, each once; all Synced on the phone; repeat 3 times.
