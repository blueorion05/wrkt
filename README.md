# WRKT

WRKT is a mobile-first workout planner, player, and log. You can start a template or an empty routine in guest mode. All guest features, including workout history and private images, use IndexedDB.

## Run locally

Use Node.js 24 LTS and npm. The workspace also supports Node.js 22.12+ on the Node 22 line.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. No environment file is needed for guest mode.

To exercise installation and the offline shell, build and preview over localhost.

```sh
npm run build
npm run preview
```

Open http://127.0.0.1:4173 once while online. Use your browser’s install control, or the Install WRKT control when the browser exposes it. On platforms that offer manual installation, use the browser’s Add to Home Screen action. Offline startup requires a completed first visit and service worker installation.

Open a saved routine and select **Download for offline use** to cache its cover and exercise guides on the current device. The status updates after the app shell and all referenced files are available locally. Routines, preferences, active sessions, history, measurements, and sync operations are saved to IndexedDB as you use WRKT. After a disconnected restart, WRKT reloads the cached shell and recovers timers from their saved deadlines. An account can sync again when the connection returns.

## Firebase configuration

### Local emulators

Install Java 25 or newer for Firebase CLI 16. Put it on your terminal’s path and start the local-only demo project.

```sh
npm run emulators
```

Copy `.env.example` to `.env.local` and set `VITE_FIREBASE_EMULATORS=true`, then restart Vite. Auth listens on port 9099 and Firestore on port 8080. The emulator prints the password-reset link to its terminal instead of sending email. The demo configuration never connects to a production Firebase project.

### Firebase project

1. Register a Firebase Web App in a Spark project. Add the project’s public web configuration to `.env.local` using the names in `.env.example`. Leave `VITE_FIREBASE_EMULATORS=false`.
2. Enable Email/Password and Google under Authentication. Set the Google support email and authorize your deployment domain. Firebase projects created after April 28, 2025 require explicitly authorizing local hosts when testing Firebase Auth against a live project. Prefer the emulator for local testing. [Firebase Auth domain settings](https://firebase.google.com/docs/auth/faq-and-troubleshooting)
3. Create the default Firestore database and select the location. Deploy the rules and index settings before exposing a live frontend. The supplied rules isolate private records by Firebase user ID.

WRKT uses Authentication, Firestore, and Hosting on Spark. The browser resizes each upload proportionally and encodes WebP, with JPEG as a fallback. The maximum compressed file size is 300,000 bytes. Each private upload lives in its own `users/{uid}/images/{imageId}` document as a native Firestore Bytes value. The private library allows up to 200 images and 30 MB of image content per account. Owners can see usage and remove images in **Profile → Image storage**. Shared links can contain up to four explicitly selected image copies and revoking a link removes its copies. Both binary fields are excluded from indexing. Built-in illustrations are small static files served by Firebase Hosting and cached with the shell. [Firestore Bytes](https://firebase.google.com/docs/reference/js/firestore.bytes) · [Firestore quotas and limits](https://firebase.google.com/docs/firestore/quotas) · [Firebase pricing](https://firebase.google.com/pricing)

Deploy the rules and indexes before serving the updated frontend. Existing uploaded JPEG data URLs are converted to the local binary cache and migrate to Firestore Bytes when the account syncs. Routine and exercise IDs and image references are preserved. Previously published links remain readable until revoked.

### Deploy after approval

Set the live web config and verify that emulator mode is off before building. These commands affect the specified project.

```sh
npx firebase login
npm run build
npx firebase deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID
npx firebase deploy --only hosting --project YOUR_PROJECT_ID
```

Never put service-account keys or server credentials in `VITE_*` variables. These values are embedded in the public frontend.

## Architecture

| Area                  | Design                                                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI                    | React, Vite, Tailwind CSS, Lucide icons, and local variable fonts. Main views use hash navigation so links work from a static host and the offline shell.                                                                                                              |
| Model                 | Zod validates routine, exercise, media, calendar, and measurement inputs. Sections hold ordered activities, individual sets, rounds, and boundary rest times.                                                                                                          |
| Workout               | Pure session transitions consume a snapshot, action, and timestamp. Both workout views share that state. Exercise and rest deadlines recover after refresh or suspension. A local transaction checks that the current activity still exists before applying an action. |
| Persistence           | IndexedDB stores records and a separate binary image cache by guest or account scope. A routine and its newly uploaded files save atomically. Saving a workout writes history and removes the active session together.                                                 |
| Sync                  | Per-record revisions, stable IDs, and the IndexedDB outbox support retries and explicit conflict resolution. Image uploads and quota changes are transactional. Routine records wait for referenced uploads, while unrelated edits can continue syncing.               |
| Sharing               | Guest links carry a bounded routine snapshot after the URL fragment. Account links use separate Firestore documents and can include opt-in native Bytes copies. Imports assign independent routine and image IDs.                                                      |
| Schedule and progress | Local civil dates drive recurring schedules and streaks. Historical session snapshots supply exercise results, totals, ratings, and exports. Charts keep measurement types separate and normalize compatible units.                                                    |
| Offline shell         | The production build serves its precached scripts, styles, fonts, manifest, and built-in guides from the service worker. Account images load on demand into the scoped IndexedDB cache. A routine download fills that cache before confirming offline availability.    |

## Verification

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm run test:rules
```

Playwright runs the production app at mobile and desktop sizes. The offline test disables all browser network access, refreshes the app, closes the browser, and relaunches the same profile while still disconnected. It checks downloaded images, workout audio and timer recovery, history, and measurement persistence. Set `WRKT_BROWSER_CHANNEL=msedge` to use Edge. Set `WRKT_RUN_EMULATOR_BROWSER=1` while the local Firebase emulators are running to test the production build with sign-in, image compression, reconnection, cross-device image downloads, sharing, and deletion. Stop a manually started Firestore emulator before running `npm run test:rules`, which starts its own.

## Limits and follow-up

- Browser and operating-system policies govern screen wake lock, audio, vibration, installation, and notifications. WRKT restores timers from deadlines when it becomes active again. Schedule reminders are local to an open browser session.
- The timer counts time spent in active phases and excludes recorded rest and pauses. You can record actual set durations independently. Exercise and workout countdowns use the device clock.
- Offline changes are made durable in local storage. Browser data clearing, private browsing, or storage eviction can remove unsynced records. Guest users can use JSON export for portability. This release exports backups and supports routine-link imports.
- Account images from other devices are available offline after they load or you download their routine. Offline downloads depend on the browser retaining site data. JSON backups include cached or reachable image files and identify files that were unavailable during export.
- A finished workout retains completed sets, skips, and the original routine snapshot. Each account has one active workout per device scope. Concurrent offline edits to the same session require choosing a version.
- A live Firebase setup and manual iOS/Android checks remain deployment-readiness steps. Verify sign-in, installation, wake lock, and audio with representative physical devices before publishing.

The hero photograph was generated for WRKT. Built-in movement illustrations and icons were drawn for this project. The artwork generator is in `scripts/make-art.ps1`.
