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

| #   | Test                                                                         | Expected               |
| --- | ---------------------------------------------------------------------------- | ---------------------- |
| 1   | Open the app after closing it completely                                     | 5 seconds or less      |
| 2   | In airplane mode, with a saved list of 2,000 test places, open the directory | List in 2 s or less    |
| 3   | Save a new list of 2,000 places after its download                           | 3 seconds or less      |
| 4   | Download 2,000 places on a 2G connection                                     | Done within 90 s       |
| 5   | Lose the connection during test 4                                            | Old list and date stay |

If test 2 is too slow, measure how long the database takes to open. SQLCipher derives its key again each time. The
app's key is already 256 random bits, so passing it as a raw key is an option. That changes how the list is
encrypted, so it needs a security and offline-sync review, and phones will need to download the list again.

## Saved list

| #   | Test                                                                                     | Expected                                                                        |
| --- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 6   | **Blocker.** Copy `jorapha-directory.sqlite` from a test build and open it without a key | Unreadable, with no facility names in the file                                  |
| 7   | Delete the key on a test build, open the app offline, then go online                     | Offline: no list. Online: a new list is saved and works offline                 |
| 8   | Damage the file on a test build, then repeat test 7                                      | Same result, with no crash                                                      |
| 9   | Force-close the app while a list is being saved. Repeat 10 times                         | The complete old list or the complete new one, never a mix                      |
| 10  | Fill the phone's storage, then update the list                                           | A "could not be saved" message. The earlier saved list is not deleted           |
| 11  | **Blocker.** Use airplane mode with a saved list                                         | The list shows its own "last updated" date, never today's                       |
| 12  | Use airplane mode after the sign-in session has expired                                  | The directory still opens                                                       |
| 13  | **Blocker.** Offline, move the phone's date 15 days ahead, then 61 days                  | 15 days: a warning. 61 days: no places, and a message explains why              |
| 14  | Offline, move the date back 1 year                                                       | A warning. Places are still shown, with their dates                             |
| 15  | Offline, with a place checked 170 days ago, move the date 11 days ahead                  | That place is hidden                                                            |
| 16  | View a place whose hours are more than 90 days old                                       | The hours are marked as possibly out of date                                    |
| 17  | Once the approved emergency notice has been added, view it offline in both languages     | It appears above the search, exactly as approved, and can be read in large text |

## Without signing in

| #   | Test                                                                                          | Expected                                              |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 18  | Without signing in, open the directory from the sign-in screen: online, then in airplane mode | It works both times. Back returns to sign-in          |
| 19  | Use your location in the directory without signing in                                         | It works after you accept                             |
| 20  | Open an e-mail sign-in link while the directory is open                                       | The directory closes and the home screen opens        |
| 21  | **Blocker.** With the app lock on, close the app completely and reopen it                     | The lock screen appears, with no way to the directory |
| 22  | **Blocker.** Sign out, then sign in with another account that uses the app lock               | Nothing from the first account appears                |
| 23  | **Blocker.** With the app lock on, end the session from the server                            | Sign-in screen. Only the public directory can open    |

## App lock and privacy cover

| #   | Test                                                                                                | Expected                                                                    |
| --- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 24  | **Blocker.** With the lock on, check the app switcher (Android and iPhone), including a fast switch | The app's content is never visible                                          |
| 25  | **Blocker.** With the lock on, leave the app until it locks, then return                            | The lock screen appears first, with no flash of content                     |
| 26  | With the lock on, answer a call, open notifications and respond to a permission request             | Content is covered each time. A short interruption does not lose the search |
| 27  | **Blocker.** Ask for your location, then lock the app before answering the permission request       | No location is used                                                         |
| 28  | Repeat test 24 with a screen reader on (TalkBack, then VoiceOver)                                   | Covered content is not read aloud                                           |
| 29  | Take a screenshot with the lock on (Android)                                                        | It is blocked                                                               |

## Location

| #   | Test                                                                       | Expected                                                   |
| --- | -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 30  | **Blocker.** Open the directory without pressing the location button       | The phone does not ask for your location                   |
| 31  | Press the location button and read the explanation. Refuse, then accept    | The phone asks only after you accept                       |
| 32  | Check the permission request on Android                                    | Only approximate location is offered                       |
| 33  | On iPhone, turn on precise location in Settings                            | It still works, and distances still show a margin of error |
| 34  | Refuse the permission permanently. Separately, turn off location services  | A clear message. Choosing a town still works               |
| 35  | **Blocker.** Capture network traffic during a location search (test build) | No position is sent                                        |

## iPhone backup

| #   | Test                                                                 | Expected                                                     |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| 36  | **Blocker.** Restore a backup of the first iPhone to a second iPhone | The old list cannot be read. A new one downloads when online |

## Staging checks for call limits

Before public launch, the technical team checks these on staging:

1. Real requests reach the database with a `cf-connecting-ip` header, and a client cannot fake it. Without it, all
   callers share one limit.
2. From one test address, call 601 of one function within 5 minutes is refused with HTTP 429, and the other function
   still works. Use a test script with no real positions. All calls must fall in the same 5-minute window (windows
   start at :00, :05, :10 and so on).
3. Hosting and API logs contain no positions.
4. Expected web traffic fits the limit. Every web search shares the web server's address, so the limit for all web
   visitors together is 600 searches in 5 minutes.
