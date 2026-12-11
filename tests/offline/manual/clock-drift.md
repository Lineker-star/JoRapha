# Scenario 5 — device clock drift ±48 h

**Expected:** the phone's clock is kept only as "client time"; the server orders by its own time; nothing is refused or
reordered because of the phone's clock.

**Steps:** Settings → System → Date & time → turn off automatic time → set the date 2 days ahead → create 3 households
and 1 visit → set it 2 days behind → create 3 more → turn automatic time back on → "Sync now".

**Pass:** all 7 on the server once, Synced on the phone; the supervisor page shows the visit with "visited … (phone
clock)" at the wrong date but "received" at the right one.
