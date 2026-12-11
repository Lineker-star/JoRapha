# Scenario 6 — low battery saver mode

**Expected:** the operating system may delay background work; records stay pending (never lost, never shown as
synced) and sync when the app is opened or "Sync now" is tapped.

**Steps:** turn on battery saver (and, if the phone has it, "ultra" saver) → create 5 households offline → go online,
leave the app in the background for 10 minutes → open the app → tap "Sync now".

**Pass:** all 5 on the server once; badges honest throughout; the app opens within 5 s.
