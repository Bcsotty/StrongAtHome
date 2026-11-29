# StrongAtHome PWA Implementation Plan

## Objective
Build an installable, offline-capable Progressive Web App for recording exercise sessions. The tracker must support exercises measured by repetitions, duration, and optional signed resistance adjustments for weighted or assisted movements.

## Product principles
- Make recording a set fast and usable on a phone during a workout.
- Work reliably without a network connection; synchronize only if a future backend is added.
- Preserve user-entered workout data and make export straightforward.
- Keep exercise measurement flexible without making basic logging complicated.

## MVP scope

### 1. Exercise catalog
- Browse, search, create, edit, and archive exercises.
- Exercise fields: name, optional notes, measurement mode, optional category, and optional equipment limited to Dumbell, Barbell, or Bodyweight.
- Measurement modes:
  - **Reps:** count repetitions.
  - **Time:** elapsed or held duration.
  - **Reps + load adjustment:** repetitions with an optional signed load.
  - **Time + load adjustment:** duration with an optional signed load.
- Load adjustment is numeric and signed: positive means extra weight, negative means assistance, and zero/blank means no adjustment recorded. Show the sign and unit clearly (for example, `+10 lb` or `−20 lb assistance`).
- Allow the user to select a preferred load unit (lb or kg); store a normalized value and display in the selected unit.

### 2. Workout logging
- Start a workout and optionally give it a name.
- Add exercises from the catalog; allow creating an exercise while logging.
- Record multiple sets per exercise. A set contains the applicable reps and/or duration, optional signed load adjustment, optional notes, and its order in the exercise.
- Edit or remove a set, reorder exercises, and remove an exercise from an in-progress workout.
- Save a workout with start/end timestamps; allow an unfinished workout to be resumed after closing or refreshing the app.
- Display recent values for an exercise to make the next set easier to enter.

### 3. History and basic insights
- List completed workouts newest first, with date, duration, and exercise summary.
- Open a workout to review and edit its recorded details.
- View an exercise's past sets and sessions, including reps, duration, and signed load adjustment.
- Keep insights descriptive in the MVP (for example, recent best or recent logged values); do not imply medical or training advice.

### 4. PWA and offline behavior
- Provide a web app manifest, app icons, theme color, and installable standalone experience.
- Register a service worker to cache the application shell and static assets.
- Store exercise definitions and workout data locally, using IndexedDB for structured records.
- Ensure create, edit, delete, workout logging, and history work offline.
- Version local data and provide a safe migration strategy before changing stored schemas.
- Explain that data is stored on the current device and provide JSON export/import as a backup path.

## Proposed data model

- **Exercise**: `id`, `name`, `notes?`, `measurementMode`, `category?`, `equipment?`, `archived`, `createdAt`, `updatedAt`.
- **Workout**: `id`, `name?`, `startedAt`, `completedAt?`, `notes?`, `createdAt`, `updatedAt`.
- **WorkoutExercise**: `id`, `workoutId`, `exerciseId`, `order`, `notes?`, `exerciseNameSnapshot`.
- **SetEntry**: `id`, `workoutExerciseId`, `order`, `reps?`, `durationSeconds?`, `loadAdjustment?`, `notes?`, `createdAt`, `updatedAt`.
- Use stable IDs and retain an exercise-name snapshot so past workouts remain readable if an exercise is renamed or archived.
- Validate that each set has the fields required by its exercise's measurement mode. Store duration in seconds and load in a normalized unit; retain the user's chosen display unit in preferences.

## Main screens and flows
1. **Home:** start/resume workout, recent sessions, quick links to exercises and history.
2. **Active workout:** add exercise, record/edit sets, reorder exercises, finish or resume.
3. **Exercise catalog and editor:** search, filter, create, edit, archive.
4. **Workout history and detail:** browse completed sessions and inspect/edit logged data.
5. **Exercise history:** review prior performance for one exercise.
6. **Settings:** preferred weight unit, data export/import, and local-data information.

## Implementation phases

### Phase 1 — Product and technical foundation
- Target: personal-use app, with iPhone as the primary device and iOS Safari as the supported browser/install path.
- Recommended client: TypeScript + React + Vite, delivered as an installable PWA. This matches the preferred languages while avoiding the App Store and a native backend for the MVP.
- Confirmed persistence decision: IndexedDB on the iPhone only; no API, server-side database, accounts, or sync in the first release. Browser data is device- and browser-specific, so provide exports that can be downloaded on the phone and transferred to a computer.
- Recommended hosting: deploy the static build to a reputable static hosting provider with HTTPS (for example, Cloudflare Pages, Netlify, or GitHub Pages). Open the HTTPS site in iOS Safari and use Share → Add to Home Screen to install it.
- Security boundary: hosting serves public application files only. Workout data stays in the browser's local storage and is not sent to the host. Do not expose a development server, home computer, database, or router port to the public internet. If cross-device data sync is later required, design a separate authenticated backend and database rather than adding an unauthenticated endpoint.
- iOS behavior: verify installability and offline behavior on a real iPhone; keep export/backup prominent because local browser storage is not a substitute for backup and is not shared with other devices. Include a human-readable CSV export of workout/set history for viewing in spreadsheet software, alongside full-fidelity JSON export/import for backup and restore.
- Define the visual system, navigation, responsive breakpoints, and accessibility requirements. Prioritize one-handed use, large touch targets, readable contrast, clear form labels/errors, and VoiceOver support.
- Establish project structure, linting/formatting, test setup, and CI/build workflow for the chosen stack.

#### Remote access and data security
- For this local-first MVP, “remote access” means opening the hosted app from the iPhone over HTTPS; it does not mean remotely accessing workout data stored on another device.
- A static HTTPS site does not require opening ports on a home router or running a server at home. HTTPS protects the connection to the host, while the host only receives normal site requests; the app must not transmit workout records.
- Browser storage is scoped to the site's origin and device/browser profile. Installing the PWA does not create shared storage or cloud backup. Protect the phone with its passcode and use the app's export/import backup flow.
- If future requirements include shared data across devices, use a managed backend with HTTPS, strong per-user authentication, authorization on every data request, secure secret handling, backups, and a private database. Never put database credentials in frontend code or expose the database directly. A private VPN such as Tailscale is an alternative for personal-only access, but adds setup to every device and does not provide public hosting.

### Phase 2 — Core domain and persistence
- [x] Implement exercise/workout/set types, validation, ID generation, and unit conversion helpers.
- [x] Add IndexedDB repositories and schema versioning/migrations.
- [x] Test CRUD operations, required-field rules, signed-load handling, and persistence across database reopen.
- [x] Connect the persistence layer to exercise catalog, workout logging, and preferences screens.

### Phase 3 — Exercise catalog
- [x] Build catalog list/search and create/edit/archive flows.
- [x] Cover all measurement modes and explain signed load adjustment in the UI.
- [x] Add unit preference selection and conversion helpers.
- [x] Restrict equipment choices to Dumbell, Barbell, and Bodyweight; safely migrate legacy labels.
- [x] Prefill an empty catalog with common bodyweight, dumbbell, and barbell exercises without overwriting existing catalog data.
- [ ] Verify all flows on iPhone and refine catalog accessibility after device testing.

### Phase 4 — Workout logging
- [x] Build start/resume, exercise selection, multiple set entry/edit/delete within one exercise section, exercise reorder/removal, and completion flows. Each catalog exercise can be added once per workout; additional sets stay grouped in its single section.
- [x] Persist each change promptly so an interruption does not lose a session.
- [x] Add recent-set prefill as a user-confirmed convenience, never as silent data entry.
- [x] Save and launch workout templates with exercise ordering, set targets, and per-set rest prescriptions.
- [x] Show completed-history personal bests and accumulated set/repetition/time totals.
- [x] Add an elapsed stopwatch for timed sets, a default rest duration, and individual set rest overrides with countdown controls.
- [x] Keep active stopwatches and rest countdowns visible in a sticky app-wide timer banner across navigation.
- [x] Add a user-selectable light/dark theme and persist the choice locally.
- [ ] Verify workout templates, timers, and dark-theme contrast on iPhone, including touch-target and VoiceOver behavior.

### Phase 5 — History and export
- Add workout list/detail and per-exercise history.
- Implement validated JSON export/import, including clear conflict/replace behavior and an import preview.
- Test that archived/renamed exercises do not corrupt historical records.

### Phase 6 — PWA, accessibility, and release hardening
- Add manifest, icons, service worker, offline shell, and install guidance.
- Verify core flows in airplane/offline mode and on supported mobile browsers.
- Check keyboard navigation, screen-reader labels, color contrast, touch targets, and form error messages.
- Add tests for migrations, backups, and realistic end-to-end workout flows; document known limits.

## Quality and acceptance criteria
- A user can create a reps exercise, a timed exercise, and weighted/assisted variants, then record and review sets for each.
- Positive, zero, and negative load values remain distinguishable and display with the configured unit.
- A workout in progress survives refresh, app closure, and loss of connectivity on the same device.
- Completed workouts and exercise history remain available offline.
- Export followed by import restores exercises, workouts, and set order without losing signed load values or timestamps.
- Invalid or incomplete sets show actionable validation and are not silently saved as complete entries.
- The primary logging flow works at mobile widths and with keyboard and assistive technology.

## Out of scope for the first release
- Accounts, cloud sync, social sharing, and multi-device conflict resolution.
- Coach plans, automatic workout programming, nutrition, and medical recommendations.
- Wearable integrations, analytics services, and advertising.

## Open decisions
- Confirm the recommended React + TypeScript + Vite stack and static HTTPS hosting provider.
- Data remains isolated on the iPhone for the first release; use CSV to view workout history on a computer and JSON for complete backup/restore.
- Whether bodyweight-only exercises should have a distinct mode or use reps/time with no load adjustment.
- Supported load increments/decimal precision and preferred default unit.
