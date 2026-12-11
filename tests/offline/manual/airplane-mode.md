# Scenario 1 — airplane mode

**Expected:** records saved offline show "Saved on this phone – not yet sent" until the server answers; nothing is
shown as received; after reconnecting, all are synced within 60 seconds.

**Steps:** sign in, wait until everything is Synced → airplane mode on → create 5 households and 2 visits → check each
shows the pending badge and the counter says 7 waiting → restart the phone → still 7 pending → airplane mode off → time
until all show Synced.

**Pass:** 7 records on the server (supervisor page / database), each once; all synced ≤ 60 s; no badge ever said
synced while offline.
