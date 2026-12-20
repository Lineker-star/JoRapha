# Phone test checklist: facility directory and app lock

These checks cannot run in CI. They are for testers with real phones, before the patient app is given to anyone
outside the team.

**Use synthetic data only.** Test on a low-cost Android phone (the reference device) and on an iPhone. Use a real
build of the app, not Expo Go: the encrypted database does not work in Expo Go. Repeat the tests after any change to
the offline list, the app lock or location.

For each test, record the phone model, system version, app build, date, tester and result (pass or fail). Open an
issue for each failure. Any failure marked **Blocker** stops the release.

## Speed

Measure each one 20 times and record the 19th fastest time (the 95th percentile).

| #   | Test                                                                                                 | Expected               |
| --- | ---------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | Open the app after closing it completely                                                             | 5 seconds or less      |
| 2   | In airplane mode, with a saved list of 2,000 test places, open the directory                         | List in 2 s or less    |
| 3   | Save a new list of 2,000 places. Use a test build that measures only the save, with no personal data | 3 seconds or less      |
| 4   | Download 2,000 places on a 2G connection                                                             | Done within 90 s       |
| 5   | Lose the connection during test 4                                                                    | Old list and date stay |

If test 2 is too slow, measure how long the database takes to open. SQLCipher derives its key again each time. The
app's key is already 256 random bits, so passing it as a raw key is an option. That changes how the list is
encrypted, so it needs a security and offline-sync review, and phones will need to download the list again.

## Saved list

| #   | Test                                                                                                                                                                                                                   | Expected                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6   | **Blocker.** Copy `jorapha-directory.sqlite` from a test build and open it without a key                                                                                                                               | Unreadable, with no facility names in the file                                                                                                                                               |
| 7   | Delete the key on a test build, open the app offline, then go online                                                                                                                                                   | Offline: no list. Online: a new list is saved and works offline                                                                                                                              |
| 8   | Damage the file on a test build, then repeat test 7                                                                                                                                                                    | Same result, with no crash                                                                                                                                                                   |
| 9   | Force-close the app while a list is being saved. Repeat 10 times                                                                                                                                                       | The complete old list or the complete new one, never a mix                                                                                                                                   |
| 10  | Fill the phone's storage, then update the list without any new safety removal                                                                                                                                          | A "could not be saved" message. The earlier saved list is not deleted                                                                                                                        |
| 11  | **Blocker.** Write down the date and time shown for a saved list, then use airplane mode until the next day                                                                                                            | The date and time have not changed                                                                                                                                                           |
| 12  | Use airplane mode after the sign-in session has expired                                                                                                                                                                | The directory still opens                                                                                                                                                                    |
| 13  | **Blocker.** Turn off automatic date and time. Update the list, then go offline. Move the date 15 days ahead, then 61 days. Finally correct the date, still offline                                                    | 15 days: a warning. 61 days: no places, and a message explains why. Corrected: the places are back without a download                                                                        |
| 14  | **Blocker.** Set the date 61 days ahead, go online and update the list. Repeat with 50 days back, then 1 year back                                                                                                     | Places are shown each time with no age warning, if their own checks are less than 180 days old                                                                                               |
| 15  | **Blocker.** Set the date 50 days back, update the list and go offline. Move the date forward 13, 15 and then 61 days from there                                                                                       | 13 days: no warning. 15 days: a warning. 61 days: no places                                                                                                                                  |
| 16  | View a place whose hours are more than 90 days old                                                                                                                                                                     | The hours are marked as possibly out of date                                                                                                                                                 |
| 17  | Once the approved emergency notice has been added, view it offline in both languages, signed in and signed out (use the language button). Repeat on a slow phone while the saved list is still opening                 | It appears above the search at once, exactly as approved, and can be read in large text                                                                                                      |
| 17a | **Blocker.** On a staging server, put the list on hold (synthetic data). Update a phone that has a list, and install the app on a new one. Then end the hold                                                           | Both show "has not been able to update this list since" with the old date. After the hold, the date moves and the message disappears                                                         |
| 17b | Repeat 17a with a list last checked more than 60 days ago                                                                                                                                                              | No places. The message does not tell people to connect or to check the date                                                                                                                  |
| 17c | Use a list where some places, then all places, have checks older than 180 days                                                                                                                                         | It says that places are hidden. It never says that there are no facilities                                                                                                                   |
| 17d | With and without a saved list: reach the call limit, stop the server, then use airplane mode                                                                                                                           | Three different messages. Only airplane mode tells people to check their connection. After the limit, the server is not asked again for 1 minute                                             |
| 17e | Leave the screen open while the list passes the 14-day limit (use a test list close to it)                                                                                                                             | The warning appears within 10 minutes                                                                                                                                                        |
| 17f | **Blocker.** On Android and iPhone, check that every date from the server is read correctly                                                                                                                            | All dates are correct, and no place is hidden by mistake                                                                                                                                     |
| 17g | **Blocker.** On staging, put the list on hold (synthetic data) and save it on a phone. Remove one place for safety on `/admin/directory`, then reopen the directory on that phone. Also install the app on a new phone | The place is hidden on both phones, and leaves web search at once. The list date does not change. It stays hidden after restarting the app in airplane mode                                  |
| 17h | **Blocker.** Remove a place, then open the directory on 2G with a saved list. Separately, remove a place **during** a large download, once letting it finish and once cutting the connection                           | First case: hidden before the download ends. Second case: hidden within seconds after the download ends or, after a cut, within about 2 minutes of reconnecting                              |
| 17i | Leave the directory open, online, and remove a place. Repeat with the app in the background, and with airplane mode on and then off while the screen stays open                                                        | Hidden within about 10 minutes with the screen open, within about 20 seconds after returning to the app, and within about 2 minutes after reconnecting. While checks fail, a message says so |
| 17j | **Blocker.** Put the list on hold and remove a place. On `/admin/directory`, record a new check, then restore the place. End the hold and update the phone. Then remove the same place again                           | A restore is refused before the check. The phone hides the old entry during the hold, and shows the place only with the new entry. The second removal hides it again                         |
| 17k | **Blocker.** Fill the phone's storage, then remove a place that is in its saved list. Restart the app in airplane mode. Free some space, go online with the directory open, then restart in airplane mode again        | The removed place never appears. The whole list may be missing until it can be saved again                                                                                                   |
| 17l | Remove every place in the phone's list for safety                                                                                                                                                                      | It says that the directory is temporarily unavailable and that this does not mean there are no facilities nearby                                                                             |
| 17m | On a test build, make opening the saved list fail once                                                                                                                                                                 | It says that the list could not be opened, not that there is none. The list appears once it opens                                                                                            |
| 17n | **Blocker.** On the website, search and keep the results open. Remove a listed place. Wait 10 minutes; repeat with the tab hidden, with the computer asleep, and by leaving the page and pressing Back                 | The results are cleared, with a message asking for a new search. A location search is never repeated by itself                                                                               |

## Without signing in

| #   | Test                                                                                                                                                                                                                        | Expected                                                                                                                                                                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18  | Without signing in, open the directory: online, then in airplane mode. Return with the Back button on screen, then with Android Back                                                                                        | It works both times, and both kinds of Back return to sign-in                                                                                                                                                                                                                   |
| 19  | Use your location in the directory without signing in                                                                                                                                                                       | It works after you accept                                                                                                                                                                                                                                                       |
| 20  | **Blocker.** With the app already open, sign in with an e-mail link. Turn the app lock on, leave the app for more than 2 minutes and return. On the lock screen, press Android Back or swipe back on iPhone, several times  | The lock always stays, and no other home screen appears. Repeat after an invalid link, and after opening the link with the app closed. Each invalid link shows its error, even twice in a row or with the directory open. After a later sign-in and sign-out, the error is gone |
| 21  | **Blocker.** With the app lock on, close the app completely and reopen it                                                                                                                                                   | The lock screen appears, with no way to the directory                                                                                                                                                                                                                           |
| 22  | **Blocker.** Account A turns the app lock on (PIN, then fingerprint or face) and signs out normally. Sign in with account B                                                                                                 | Nothing from A appears, and B has no lock. B sets a different PIN: A's PIN never opens B. If A signs in again, A has no lock until they turn it on                                                                                                                              |
| 23  | **Blocker.** With account A's app lock on, end the session on the server. Go online, then wait for the app to refresh its session (up to 1 hour) or reopen it after that. Sign in with account B, then later with account A | Sign-in screen, and only the public directory can open. B is never asked for A's PIN, fingerprint or face. A is asked for A's own PIN. Wrong PINs for one account never count for the other                                                                                     |
| 23a | Request an SMS code, open the directory, go back, then enter the code                                                                                                                                                       | The code can still be entered, without a new SMS                                                                                                                                                                                                                                |

## App lock and privacy cover

| #   | Test                                                                                                                                                                                                                                                                                                                | Expected                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 24  | **Blocker.** With the lock on, check the app switcher (Android and iPhone), including a fast switch                                                                                                                                                                                                                 | The app's content is never visible                                                                                    |
| 25  | **Blocker.** With the lock on, leave the app until it locks, then return                                                                                                                                                                                                                                            | The lock screen appears first, with no flash of content                                                               |
| 26  | With the lock on, answer a call, open notifications and respond to a permission request                                                                                                                                                                                                                             | Content is covered each time. A short interruption does not lose the search                                           |
| 27  | **Blocker.** Ask for your location, then lock the app before answering the permission request                                                                                                                                                                                                                       | No location is used                                                                                                   |
| 28  | Repeat test 24 with a screen reader on (TalkBack, then VoiceOver)                                                                                                                                                                                                                                                   | Covered content is not read aloud                                                                                     |
| 29  | Take a screenshot with the lock on (Android)                                                                                                                                                                                                                                                                        | It is blocked                                                                                                         |
| 29a | **Blocker.** Enter the correct PIN and leave the app at once, for more than 2 minutes. Repeat with fingerprint or face                                                                                                                                                                                              | The app is locked when you return, even if the first check finishes late                                              |
| 29b | On a test build, make reading the lock setting fail. Separately, delete only its flag (`jorapha.applock.<account id>.enabled`). Open the app each time                                                                                                                                                              | It stays locked, and offers to try again or sign out. Trying again shows a spinner. Signing out clears a deleted flag |
| 29c | **Blocker.** Use a test build. Enter 5 wrong PINs with removal of the stored session made to fail, then enter the correct PIN and try fingerprint or face. Repeat in airplane mode with an expired session: force-close the app right after the fifth PIN, reopen it, and try the correct PIN, fingerprint and face | After the fifth wrong PIN, nothing opens the app, also after restarting. Only signing in again ends it                |
| 29d | **Blocker.** CHW app (Android): take a screenshot on the sign-in screen                                                                                                                                                                                                                                             | Blocked: the phone says it cannot capture, or the image is black                                                      |
| 29e | **Blocker.** CHW app (Android): take a screenshot and start a screen recording on the households list and during a visit                                                                                                                                                                                            | Blocked or black, with no household name visible                                                                      |
| 29f | **Blocker.** CHW app (Android): open recent apps while the households list is shown                                                                                                                                                                                                                                 | The preview is blank, with no household data                                                                          |

## Location

| #   | Test                                                                                                                  | Expected                                                   |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 30  | **Blocker.** Open the directory without pressing the location button                                                  | The phone does not ask for your location                   |
| 31  | Press the location button and read the explanation. Refuse, then accept                                               | The phone asks only after you accept                       |
| 32  | Check the permission request on Android                                                                               | Only approximate location is offered                       |
| 33  | On iPhone, turn on precise location in Settings                                                                       | It still works, and distances still show a margin of error |
| 34  | Refuse the permission permanently. Separately, turn off location services                                             | A clear message. Choosing a town still works               |
| 35  | **Blocker.** Capture network traffic during a location search (test build)                                            | No position is sent                                        |
| 35a | **Blocker.** Ask for your location. While the permission request is open, sign out (or end the session on the server) | No location is used                                        |

## iPhone backup

| #   | Test                                                                 | Expected                                                     |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| 36  | **Blocker.** Restore a backup of the first iPhone to a second iPhone | The old list cannot be read. A new one downloads when online |

## Staging checks for call limits

Before public launch, the technical team checks these on staging:

1. Real requests reach the database with a `cf-connecting-ip` header, and a client cannot fake it. Without it, all
   callers share one limit.
2. From one test address, call 601 of one function within 5 minutes is refused with HTTP 429, and the other two
   public functions still work. Use a test script with no real positions. All calls must fall in the same 5-minute window (windows
   start at :00, :05, :10 and so on).
3. Hosting and API logs contain no positions.
4. **The website has its own limit per visitor, set up at the web host without logging positions.** Every web search
   shares the web server's address. Without this, one visitor can use all 600 searches in 5 minutes and stop web
   search for everyone. Raising the limit does not solve this.
5. The API gateway has its own limit, which also counts failed requests. Send more than 600 searches in one 5-minute
   window with the header `Accept: application/vnd.pgrst.object+json` and no real positions. The gateway must stop
   them: the database does not count requests that fail and are rolled back.
6. Backups do not keep the temporary call records. Ask Supabase which kind of backup is used. Any logical dump must use
   `--no-unlogged-table-data`.
7. An alert outside the database reports when the `publish-directory` or `directory-call-cleanup` job stops.

## Staging checks for the published list

1. Make the test list suddenly empty (synthetic data). Web search must say at once that it is temporarily
   unavailable. After an admin confirms the empty list, it must say that no listed facility matches.
2. Make the number of places drop by half, and by at least 5. The list must still be published. Admins must see one
   notice, and `/admin/directory` must show the drop. Repeat with a drop in several steps within 24 hours.
3. Decide who checks these notices, and how quickly. They appear only inside JoRapha, not by e-mail or push.

## Before the first deployment of these changes

Check the migration history of every hosted database. If it already contains an earlier version of `0020`, `0021` or
`0022`, stop: `db push` would not apply the changes, and running `0022` again would fail. Write new migrations instead.

## Protection of safety removals

1. Before launch, choose a protected place **outside the database** for a copy of every removal and restore (place ID,
   action, date, reason and admin), and who keeps it up to date. After a restore, the database, its audit log and its
   notices are all missing the same records.
2. Before public launch, serve `directory_removals` through a short-lived cache, or use a gateway limit that one person
   on a shared mobile address cannot use up for everyone. Alert on HTTP 429 answers.

## After restoring a database backup

1. Stop the `publish-directory` job. Block public access to **all three** functions (`nearby_facilities`,
   `directory_snapshot` and `directory_removals`), and signed-in access to the location and service tables.
2. Using the copy kept outside the database, repeat every removal, check and restore made after the backup, **in the
   original order**, and every other facility change.
   - Phones never forget a removal that they received. A place whose removal was lost stays hidden on those phones
     until it is removed and then restored again on the server.
   - A removal that was restored after the backup is active again on the server. Review it, then restore it again.
     A phone that already received that restore can still show its newer entry. If the place must be hidden, restore
     it and remove it again: a new removal hides it everywhere.
3. Have a second person compare the result with the outside copy. Publish the list, check it on `/admin/directory`,
   then reopen access. Until a newer list is published, phones correctly refuse the older one.

If publishing stops with `DIRECTORY_CLOCK_ERROR`, the list has a date in the future. Check the server clock. Do not
change the date by hand: correct it with a reviewed migration. Phones that saved the wrong date refuse newer lists
until that date, so plan an app update too.

## Step 2.2 on the phone (online only)

Use the test project with registration opened from Admin → Test environment, and synthetic people only.

- [ ] Patient app → My record: register with a birth year only; the JoRapha ID appears; the date shows as a year.
- [ ] Patient app: turn sharing with clinicians off and on; the change is kept after closing the app.
- [ ] Patient app: add an emergency contact; add a child; ask an adult for access with their JoRapha ID and family name.
- [ ] Patient app (second account): answer the request; then end the access; the first account sees it ended.
- [ ] Patient app in airplane mode: My record says it needs a connection and nothing is saved.
- [ ] Tap Save twice quickly on a slow connection: only one record, contact or child is created.
- [ ] CHW app → Enrol a person: search a seeded name in your catchment; similar records appear; a name outside it does not.
- [ ] CHW app in airplane mode: the search says nothing was sent; the enrolment section says it cannot be completed yet.

## Step 4.2 — sync protocol v2 on a real Android phone (owner)

CHW app build from `main` after PR "Step 4.2 CHW app on sync protocol v2". Synthetic households only.

1. Sign in as a test CHW with an active catchment. Wait until the household list shows **Synced** everywhere.
2. Turn on **airplane mode**. Create 5 households. Each shows **Saved on this phone – not yet sent** (pending).
3. **Restart the phone.** Open the app: the 5 households are still there, still pending. Nothing says received.
4. Turn airplane mode **off**. Within **60 seconds** all 5 show **Synced**. Note the time it took.
5. Turn airplane mode on again, edit one household's member count, then ask a second person to edit the same household
   on another phone (online). Turn airplane mode off: the first phone shows **Conflict** with "Your version stays on
   this phone until it is reviewed", and the household keeps the server's value.
6. Revoke the phone from the admin area (Admin → devices). Open the app: the local data is erased and the CHW is
   signed out.

7. **Upgrade:** on a phone with the previous build, create a household in airplane mode, force-close the app,
   install the new build, then go online: the household shows **Synced** (not rejected) and exists once on the server.

Pass: no household lost or duplicated (check the server list), every badge honest at each step, step 4 under 60 s.
Record the result, the phone model and the Android version in `docs/field/`.
