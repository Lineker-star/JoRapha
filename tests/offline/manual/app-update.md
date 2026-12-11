# Scenario 8 — schema version mismatch after an app update

**Expected:** records queued by an older app are still accepted after the update (same schema version) or refused with
"update the app" and kept visible; never silently dropped. The server tests S8 cover a newer-schema operation.

**Steps:** with the previous CHW build, create 5 households offline → force-stop → install the new build over it
(same signing key) → open, unlock → go online.

**Pass:** all 5 on the server once and Synced (or, if a schema change ever makes them unsendable, each shows the
"Update the app, then sync again" message and stays on the phone).
