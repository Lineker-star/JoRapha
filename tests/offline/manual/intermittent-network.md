# Scenario 2 — intermittent network (toggle every 10 s)

**Expected:** uploads that fail are retried with growing waits (5 s doubling, max 15 min); "Sync now" retries at once;
nothing is duplicated when a request succeeds on the server but its answer is lost.

**Steps:** on mobile data, create 10 households and 3 visits while a second person toggles airplane mode on/off every
10 seconds for 3 minutes (a timer helps). Then leave the network on and tap "Sync now".

**Pass:** every record on the server exactly once; every badge ends Synced; none ever showed Synced before the server
answered.
