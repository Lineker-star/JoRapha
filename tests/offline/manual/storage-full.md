# Scenario 7 — storage nearly full

**Expected:** with less than ~100 MB free, saving either succeeds or clearly fails with "not saved, try again" — never
a record that looks saved but is not in the queue; existing pending records are kept.

**Steps:** fill the phone (copy large videos) until under 100 MB free → create 5 households and 2 visits → note any
error → free space → "Sync now".

**Pass:** every record the app said was saved reaches the server once; any refused save showed an error and was not
counted as saved.
