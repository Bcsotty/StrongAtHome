# StrongAtHome PWA Implementation Plan

## Objective
Build an installable, offline-capable Progressive Web App for recording exercise sessions. The tracker must support exercises measured by repetitions, duration, and optional signed resistance adjustments for weighted or assisted movements.

## Status and next steps (updated 2026-11-30)

### Current state
- **814 Vitest unit/component tests across 60 test files** and **300 passed / 22 iPhone-only skipped / 0 failed Playwright e2e runs across 25 `e2e/*.e2e.ts` specs**; lint, `tsc -b` (including `e2e/` and `playwright.config.ts`), and the production build are green. Test commands, `E2E_PORT`, `e2e/helpers.ts` and `e2e/uatHelpers.ts` drivers, `pinClock` vs `setClockStart`, the visual audit, IndexedDB isolation, accessible locators, dialog/timer patterns, and validation limits are documented in `docs/TESTING.md`.
- **Data layer complete (`DATABASE_VERSION = 5`, backup `formatVersion: 3`):**
  - `SetEntry.completedAt` (`undefined` = planned row in an active workout; ISO timestamp = checked/completed set), backfilled from `createdAt` on DB v4→v5 upgrade (`src/storage/database.ts`) and when importing `formatVersion: 1` or `2` backups (`src/storage/backup.ts`).
  - `DatabaseBlockedError` (`src/storage/database.ts`, `src/storageErrors.ts`, `src/StorageBlockedBanner.tsx`) surfaces an app-wide reload/dismiss banner if another open tab blocks an IndexedDB version upgrade past `3,000` ms.
  - `TemplateRepository` (`src/storage/templateRepository.ts`) and extracted `SetRepository` (`src/storage/setRepository.ts`, `src/storage/workoutSetup.ts`, `src/storage/workoutHistory.ts`): atomic `deleteSetAndRenumber`, `addPlannedSet`, `setSetCompletion`, `countIncompleteSets`, `finishWorkout` / `NoCompletedSetsError`, `buildSeededSets`, and stale-tab write protection guarding set mutations against workouts already completed or removed in another tab.
  - Active-workout set caps (`MAX_SETS_PER_WORKOUT_EXERCISE = 50`, `MAX_SETS_PER_WORKOUT = 500` in `src/domain/validation.ts` and `src/storage/workoutSetLimits.ts`), post-merge record-count and target-set validation (`src/storage/backupImportValidation.ts`), rejection of planned sets inside completed workouts, 24-hour future-timestamp sanity checks on imported active workouts/sets, and range checks on `localStorage` timer values (`src/workoutTimerStorage.ts`, `MAX_FUTURE_SKEW_MS = 60_000`).
  - `deleteAllData()` (`src/storage/resetData.ts`, `repository.deleteAllData`): atomically clears all seven IndexedDB stores and removes `strong-at-home*` `localStorage` keys while preserving the service-worker cache so offline support continues working.
- **Default rest unified on `MAX_DEFAULT_REST_SECONDS` (`0–3600` seconds):** enforced in `repository.saveDefaultRestSeconds`, `SettingsPanel`, and `WorkoutDetailsSheet` (which reverts invalid edits). Backup import still accepts legacy `defaultRestSeconds` values up to `86,400` (`MAX_REST_SECONDS`) and clamps the stored preference to `3600`.
- **UI and UAT rounds 1 & 2 (`UAT-1`…`UAT-19`) complete:**
  - **Home dashboard:** `Start an empty workout` / `Resume workout`, collapsible template folders, long-press drag-and-drop of template cards between folders with auto-scroll (`useTemplateDrag`, `templateDrag`, `TemplateDragGhost`, keeping `Move to folder` as the accessible menu path), 2-column template cards with `…` menus and per-template last-performed dates, `≥ 16 px` spacing above the summary card, live stats, and recent sessions.
  - **Templates & picker:** standalone `TemplateEditor` with inline `New folder` creation and optional blank set targets, `TemplatePreview` sheet, and shared modal `ExercisePicker` (`PickerSearch` with `Clear search` and preserved search focus / keyboard while tapping results, filters, sort toggle, A–Z jump index, multi-select, inline `ExerciseForm`).
  - **Auto-naming:** revised local start-time windows (`00:00–05:59` Early morning, `06:00–11:59` Morning, `12:00–16:59` Afternoon, `17:00–20:59` Evening, `21:00–23:59` Night; `"Late night"` retired while preserving stored names on older workouts).
  - **Compact workout screen:** `WorkoutHeader` (sticky elapsed toolbar + `Finish`, `Workout options` menu, date + elapsed `m:ss` / `h:mm:ss` lines), `WorkoutDetailsSheet`, `ExerciseSetCard`, `SetRow`, `RestRow`, and `SwipeToDelete` (`Set / Previous / load / Reps-or-Time / ✓` columns, prefilled rows from previous session or template targets, editable/removable rest rows, swipe-to-delete with set-number menu alternatives including `Toggle load sign (±)`, `+ Add Set (m:ss)`), `useWorkoutSets`, `useSerialQueue`, `useActiveWorkout`, `useFinishWorkout` (incomplete-set discard confirmation, empty-workout discard, and `Cancel workout` from both the bottom button and `Workout options`), replacing the removed `WorkoutExerciseCard` and `setForm`.
  - **Timers, alerts & Settings:** `computeActiveRest` over `SetEntry.completedAt`, event-driven + visibility + 5 s requery in `ActiveTimerBanner`, minimized workout bar (`Open workout <name>`, `Skip`, `+15s`) on non-workout screens, Web Audio two-tone rest chime (with vibration fallback), background system notifications while the app is running (installed Home Screen PWA required on iOS), `RestAlertSettings` (`Rest timer sound`, `Test sound`, `Rest timer notifications`), and `DeleteDataSection` (`Delete all data`).
- **Accessibility & modal hardening complete:** 4.5:1 text and 3:1 control-border contrast in light and dark themes, ≥ 44×44 px touch targets, 16 px form inputs, `useScrollLock` (`position: fixed` body pinning with ref counting across nested sheets/dialogs and scroll restoration on close), and `useFocusTrap` / `restoreFocus` (including waiting via `MutationObserver` when a dialog trigger is temporarily `disabled` while busy).
- **PWA, CI, and static HTTPS hosting configured:** GitHub Pages deployment at `https://bcsotty.github.io/StrongAtHome/` via `.github/workflows/deploy.yml` and CI verification via `.github/workflows/ci.yml` with least-privilege permissions.
- **Verification boundary:** Automated Playwright UAT + visual-audit specs (`docs/UAT.md`) are the acceptance gate (the user does not perform manual UAT). Real-device iPhone behaviour remains unverified in automation: iOS scroll lock, on-screen keyboard retention, touch drag, Web Audio unlock, Home Screen notifications, and safe areas.

### Resolved browser QA issues
All previously listed browser QA issues—light/dark muted-text and control contrast, sub-44px touch targets, 390×844 light/dark visual review of History and Settings, and inconsistent default-rest bounds across Settings, WorkoutLogger, and backup import—have been resolved.

### Next steps (in order)
Completed milestones:
- [x] Choose a static HTTPS host (`https://bcsotty.github.io/StrongAtHome/`, `.github/workflows/deploy.yml`).
- [x] Complete initial iPhone trials and merge core Playwright e2e + CI workflows (`.github/workflows/ci.yml`).
- [x] Implement **Phase 7 — UAT feedback (2026-11-29)** (`UAT-1`…`UAT-5`) and visual audit (`e2e/uat-visual.e2e.ts`).
- [x] Implement **Phase 8 — UAT round 2 (2026-11-29/30)** (`UAT-3` revised, `UAT-6`…`UAT-19`), storage/backup v5/v3 hardening, and full Playwright UAT coverage.

Up next (in order):
1. **Decide on background push notifications:** resolve the open 1-3-1 decision with the user on whether to add a Web Push server so rest notifications can arrive when the app is closed or suspended on iOS, or keep notifications local-only while the app is running.
2. **Exercise reference links** (see [Future enhancements (backlog)](#future-enhancements-backlog)).
3. **Polish:** split `src/storage/repository.ts` (`641` lines), `src/WorkoutHistory.tsx` (`490` lines), `src/SettingsPanel.tsx` (`397` lines), and `src/storage/backup.ts` (`393` lines); extract the shared visual-audit helper used by `e2e/uat-visual.e2e.ts` and `e2e/uat-18-delete-data.e2e.ts`; raise the 9–10 px hint text; and pin GitHub Actions to commit SHAs.

> **Note on real-device coverage:** Automated Playwright specs are the UAT gate rather than a manual re-test checklist, so real-device iPhone behaviour remains unverified for iOS scroll lock, keyboard focus, touch long-press drag, Web Audio unlock, Home Screen notifications, and safe areas.

### How to resume
```powershell
cd "C:\Users\Brett Csotty\Documents\dev\StrongAtHome"
npm install   # if needed
npm test
npm run lint
npm run build
npm run test:e2e
npm run preview   # QA the production build locally
```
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
- **SetEntry**: `id`, `workoutExerciseId`, `order`, `reps?`, `durationSeconds?`, `loadAdjustmentKg?`, `restSecondsAfter?`, `notes?`, `completedAt?` (`undefined` for planned rows in an in-progress workout), `createdAt`, `updatedAt`.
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
- [x] Audit workout templates, timers, dark-theme contrast, and touch targets in mobile-viewport browser QA.
- [ ] Verify workout templates, timers, dark-theme contrast, touch targets, and VoiceOver behavior on a real iPhone.

### Phase 5 — History and export
- [x] Add workout list/detail and per-exercise history.
- [x] Implement validated JSON export/import, including clear conflict/replace behavior and an import preview.
- [x] Add CSV export of completed sets.
- [x] Test that archived/renamed exercises do not corrupt historical records.

### Phase 6 — PWA, accessibility, and release hardening
- [x] Add manifest, PNG icons, service worker, and offline shell.
- [x] Choose a static HTTPS host (GitHub Pages at `https://bcsotty.github.io/StrongAtHome/`) and configure automated deployment on push to `master` (`.github/workflows/deploy.yml`).
- [x] Add install guidance (Settings and README).
- [x] Add backup/import validation and hardening tests.
- [x] Audit keyboard navigation, screen-reader labels/roles, color contrast, touch targets, and form error messages in the browser.
- [ ] Verify core flows, VoiceOver (dialogs, fieldset legends, timer announcements), and safe areas in airplane/offline mode on a real iPhone.
- [x] Add realistic end-to-end workout-flow tests (`e2e/*.e2e.ts` and `.github/workflows/ci.yml`).
- [x] Document known limits.

### Phase 7 — UAT feedback (2026-11-29)
Full feedback log, verbatim acceptance criteria, Playwright spec traceability, and the real-device checklist live in [`docs/UAT.md`](docs/UAT.md).

- [x] UAT-1: Create templates without a workout (standalone template editor from Home `+ Template`, required name ≤ 80 chars, optional folder, picker-based exercises, per-exercise target sets and rest seconds, reorder/remove, save without creating a workout, and edit/duplicate/move/delete with in-app confirm).
- [x] UAT-2: Home workout dashboard (`Start an empty workout` / `Resume workout`, Templates section with `+ Template` and `New folder`, collapsible folders with count and `…` Rename/Delete that unfiles templates, `My templates (n)` for unfiled templates, and 2-column template cards with summary, relative last-performed or `Never`, and `…` menu at 375–390px in light and dark).
- [x] UAT-3: Time-of-day workout auto-naming (empty workouts start without a name prompt using local start-time windows, template workouts use the template name, workout details keep the name editable, and older unnamed workouts display an auto name in History).
- [x] UAT-4: Template preview dialog (accessible dialog with Close, template name, Edit, `Last performed: <relative date | Never>`, `N × <exercise name>` rows with body part underneath, and `Start workout` or `Resume current workout` with explanation when a session is active).
- [x] UAT-5: Modal exercise picker (shared by active workouts and the template editor; full-height accessible dialog with Close, New, and `Add (n)`, search, Body part and Equipment filters, A–Z/Z–A sort toggle, letter-grouped results with A–Z jump index, multi-select, disabled `Added` rows, `Create “<query>”` empty state, inline New exercise form with auto-select, and single `<select>` dropdown removed).
- [x] UAT e2e specs written and passing (`e2e/uat-*.e2e.ts`, including `e2e/uat-visual.e2e.ts`).

#### Security hardening
- **GitHub Actions workflow permissions:** `.github/workflows/deploy.yml` scopes `pages: write` and `id-token: write` exclusively to the `deploy` job (`build` uses `contents: read` and `pages: read` with `persist-credentials: false`), and `.github/workflows/ci.yml` sets `permissions: contents: read` with `persist-credentials: false` on `actions/checkout`.
- **Template & target-set bounds:** Enforced across `src/domain/validation.ts`, `src/storage/templateRepository.ts`, `src/storage/backup.ts`, and `src/storage/repository.ts`: at most `50` exercises per template (`MAX_TEMPLATE_EXERCISES`), `50` target sets per template exercise (`MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE`), and `20,000` total template target sets across all stored/imported templates (`MAX_TOTAL_TEMPLATE_TARGET_SETS`).
- **Template & folder name bounds:** Template names are capped at `80` characters (`MAX_TEMPLATE_NAME_LENGTH`, including clamping the base name before appending `" (copy)"` in `duplicateTemplate`) and folder names at `60` characters (`MAX_FOLDER_NAME_LENGTH`).
- **Legacy template-name truncation on import:** Backup validation accepts legacy template names up to `200` characters (`BACKUP_TEXT_LIMITS.name`), and `repository.importBackup` trims and truncates them to `80` characters on write.
- **Duplicate catalog exercise IDs rejected:** Templates cannot repeat the same `exerciseId` (`DUPLICATE_TEMPLATE_EXERCISES` in `validateWorkoutTemplate` and `TemplateRepository`).
- **Folder `order` overflow reindexing:** `createTemplateFolder` reindexes existing folders sequentially (`0..n-1`) in the same `readwrite` transaction if `nextOrder` would exceed `MAX_ORDER` (`100,000`).
- **Repository-assigned workout exercise order:** `repository.addExerciseToWorkout` assigns `max(existing.order) + 1` inside the `readwrite` transaction rather than trusting the caller's `order`.
- **Partial-add feedback:** When multi-select addition in `WorkoutLogger` fails partway through, the status message reports how many exercises succeeded and names the exercise that failed (`"Added M of N exercises. <Name> could not be added. Please try again."`).

#### Design notes
- **`TemplateFolder` store (DB v4):** Bump `DATABASE_VERSION` from `3` to `4` in `src/storage/database.ts` to add a `templateFolders` object store (`id`, `name`, `order`, `createdAt`, `updatedAt`) and optional `folderId` on `WorkoutTemplate`. Extend JSON backup export, preview, record limits, and merge/replace import in `src/storage/backup.ts` while keeping existing `formatVersion: 1` backups without folder fields importable.
- **`Workout.templateId` for last performed:** Record optional `templateId?: string` on `Workout` when starting a session from a template (`startWorkoutFromTemplate`), derive each template's last-performed timestamp strictly from the latest `completedAt` of completed workouts matching its own `templateId` (never from exercise history; in-progress workouts with `completedAt === undefined` do not count, and duplicated templates receive a new `id` so they show `Never` until completed), and preserve `templateId` in JSON backups.
- **Auto-name as a pure domain function:** Implement time-of-day workout naming as a pure function in `src/domain/` over local `startedAt` hours (`00:00–04:59` Late night, `05:00–08:59` Early morning, `09:00–11:59` Morning, `12:00–16:59` Afternoon, `17:00–20:59` Evening, `21:00–23:59` Night), reused both when creating empty workouts and as the display fallback for older unnamed workouts (`!workout.name?.trim()`) in History and Home.
- **Reusable `ExercisePicker` / `ExerciseForm` / `useFocusTrap`:** Extract modal focus trapping, `Escape` handling, and trigger focus restoration from `src/ConfirmDialog.tsx` into a reusable `useFocusTrap` hook shared across `ConfirmDialog`, template preview, template editor, and `ExercisePicker`; extract `ExerciseForm` from `src/ExerciseCatalog.tsx` for reuse inline inside `ExercisePicker`; and mount `ExercisePicker` in both `WorkoutLogger` and the template editor.
- **Templates and folders as a cohesive repository aggregate:** Group template and `TemplateFolder` persistence operations in `WorkoutRepository` so multi-store updates execute atomically in single IndexedDB `readwrite` transactions (including unfiling templates when deleting a folder, validating target folders on move/save/duplicate, and atomic backup merge/replace).

### Phase 8 — UAT round 2 (2026-11-29/30)
Full round-2 feedback, acceptance criteria, Playwright spec traceability, accepted behaviour clarifications, and open Web Push decision live in [`docs/UAT.md`](docs/UAT.md).

- [x] UAT-3 (revised): Shift local auto-naming windows to `00:00–05:59` Early morning and `06:00–11:59` Morning (retiring `"Late night workout"` while keeping stored names on existing workouts) and test all window edges (`e2e/uat-3-auto-naming.e2e.ts`).
- [x] UAT-6: Create a folder inline from `TemplateEditor` (`New folder` prompt preserving the unsaved draft, 60-character limit, auto-selecting the created folder).
- [x] UAT-7: Preserve `ExercisePicker` search focus and on-screen keyboard when selecting/unselecting results, add `Clear search` (`PickerSearch`), and keep keyboard/VoiceOver checkbox activation working.
- [x] UAT-8: Make template set targets (reps, duration, load) optional while validating entered values and seeding planned set rows for blank targets.
- [x] UAT-9: Finish flow with incomplete sets (`useFinishWorkout`, `SetRepository.finishWorkout` / `NoCompletedSetsError`): confirm discarding unchecked sets and removing exercises with zero completed sets, or offer to discard the workout when nothing is completed—never forcing values.
- [x] UAT-10: Ensure a ≥ 16 px visible gap between the Home template grid/empty state and the workout summary card at 375–390 px in light and dark themes.
- [x] UAT-11: Lock background page scroll under modals and sheets (`useScrollLock`) while preserving internal modal scroll and restoring scroll offset on close; restore focus across busy/disabled triggers (`restoreFocus`).
- [x] UAT-12: Active workout elapsed stopwatch (`m:ss`, switching to `h:mm:ss` at one hour) under the workout date and in the sticky `WorkoutHeader` Finish toolbar, surviving navigation and reload.
- [x] UAT-13: Rest timer alerts (`src/restAlerts.ts`, `RestAlertSettings`): foreground Web Audio two-tone chime (with `navigator.vibrate` fallback), background `"Rest finished — <exercise>"` notifications while the app is running (installed PWA required on iOS), and Settings toggles (`Rest timer sound`, `Test sound`, `Rest timer notifications`).
- [x] UAT-14: Minimized workout bar (`ActiveTimerBanner` on non-workout screens) showing workout name, elapsed clock, running stopwatches, and rest countdown (`Skip` / `+15s`), reopening the workout on tap (`Open workout <name>`).
- [x] UAT-15: Compact set logging (`WorkoutHeader`, `WorkoutDetailsSheet`, `ExerciseSetCard`, `SetRow`, `RestRow`, `SwipeToDelete`, `useWorkoutSets`, `useSerialQueue`, `useActiveWorkout`): `Set / Previous / load / Reps-or-Time / ✓` columns, editable/removable rest rows, swipe-to-delete on sets and rests, set-number menu with `Toggle load sign (±)`, `+ Add Set (m:ss)`, and removal of the old `WorkoutExerciseCard` and `setForm`.
- [x] UAT-16: Per-set `Previous` column and automatic planned-row seeding/prefill from the most recent completed session or template targets (`buildSeededSets`, `readPreviousSets`).
- [x] UAT-17: Long-press template drag-and-drop between folders and `My templates` on Home (`useTemplateDrag`, `templateDrag`, `TemplateDragGhost`) with auto-scroll, collapsed/empty folder drop support, `Escape` cancel, and `Move to folder` retained as the accessible menu path.
- [x] UAT-18: Settings → Your data → `Delete all data` (`DeleteDataSection`, `deleteAllData()`), clearing all IndexedDB stores and `strong-at-home*` `localStorage` keys and reloading into a clean first-run state while preserving the service-worker cache.
- [x] UAT-19: Cancel an in-progress workout from either the bottom `Cancel workout` button or `Workout options → Cancel workout` with in-app confirmation, deleting the active workout and its sets without touching completed History.
- [x] Data & security hardening (`DATABASE_VERSION = 5`, backup `formatVersion: 3`, `50`/`500` set caps, post-merge record limits, 24 h future-timestamp checks, stale-tab set write guards, `DatabaseBlockedError` banner) and full Vitest (`814` tests) + Playwright (`300` passed / `22` skipped) verification.

#### Design notes
- **`SetEntry.completedAt` contract, DB v5 & backup v3:** Planned rows in an active workout store `completedAt: undefined` (allowing blank or partial inputs while editing), whereas checking `✓` stamps `completedAt` and validates required mode fields (`validateSetEntry`). `DATABASE_VERSION = 5` backfills `completedAt = createdAt` on existing stored sets and adds a 3 s `blocked` grace timer that surfaces `DatabaseBlockedError` through `StorageBlockedBanner`. Backup exports write `formatVersion: 3`; `normalizeBackup` backfills v1/v2 sets, `validateImportedWorkoutRows` rejects planned sets inside completed workouts, multiple active workouts, active set counts above `50`/`500`, and active timestamps > 24 hours in the future, and `validateMergedRecordCounts` enforces `BACKUP_RECORD_LIMITS` on the merged result before writing.
- **`SetRepository` & serialized UI writes:** Set persistence, sibling renumbering (`deleteSetAndRenumber`), planned-row seeding (`buildSeededSets` / `addPlannedSet`), completion toggling (`setSetCompletion`), `countIncompleteSets`, `finishWorkout` (`NoCompletedSetsError`), and stale-tab parent/completion checks live in `src/storage/setRepository.ts` (with transactional workout setup in `src/storage/workoutSetup.ts`). On the UI side, `useSerialQueue` runs row `onBlur` commits and `✓` completion toggles sequentially with a generation counter so rapid interactions cannot race or apply after workout switches/unmount.
- **Finish & cancel workout flows:** `useFinishWorkout` inspects `countIncompleteSets(workout.id)` (after verifying no exercise stopwatch is running): `0` completed sets prompts `"No completed sets"` → `"Discard workout"` (deleting the workout and returning Home); `> 0` incomplete sets prompts `"Finish with N incomplete set(s)?"` → `"Discard and finish"` (`SetRepository.finishWorkout` deletes unchecked sets, renumbers remaining sets, and deletes exercises left with zero completed sets in one `readwrite` transaction); and `cancelWorkout` confirms `"Cancel this workout?"` from either `WorkoutHeader`'s menu or the bottom `CancelWorkoutButton`.
- **Timer & alert architecture:** `computeActiveRest` (`src/domain/restTimer.ts`) derives the active countdown purely from the latest completed set's `completedAt` plus optional Skip/`+15s` deadline overrides in `localStorage` (`src/workoutTimerStorage.ts`, pruned via `spentDeadlineSetIds` and `pruneRestDeadlines`). `ActiveTimerBanner` stays mounted across routes, re-queries IndexedDB on `workoutEvents` (`notifyWorkoutChanged`), `visibilitychange`, exact rest deadlines (capped at 60 s per timeout), and a 5 s safety-net interval, renders the minimized workout bar on non-workout pages, and calls `alertRestFinished` (`src/restAlerts.ts`), which deduplicates by `setId:endsAt`, enforces 5 s foreground / 120 s background staleness cutoffs, plays a two-tone Web Audio chime unlocked on first user gesture (with vibration fallback), or posts a service-worker/browser notification when hidden.
- **Pointer-event template DnD & modal polish:** Because HTML5 drag-and-drop is unreliable on iOS Safari, `useTemplateDrag` + `templateDrag.ts` use Pointer Events plus a non-passive `touchmove` guard: a `350` ms stationary hold (`≤ 8` px movement) lifts the card with a floating `TemplateDragGhost`, auto-scrolls within `80` px of viewport edges, highlights `[data-drop-folder-id]` targets (including collapsed folders and an empty `My templates` drop zone), and swallows only the trailing click on the dragged card/pointer so taps and scrolling stay intact. `useScrollLock` pins `document.body` (`position: fixed; top: -<scrollY>px`) with a reference count for stacked dialogs, and `restoreFocus` observes `disabled` via `MutationObserver` (up to 3 s) so buttons disabled during async confirm handlers still regain focus.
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

## Future enhancements (backlog)
- **Exercise reference links (wanted next):** Attach one or more links to an exercise (Instagram reels, YouTube videos, articles) so form and tips are easy to pull up. Design notes:
  - Accept `https:` URLs only, with an optional label.
  - Open links with `target="_blank" rel="noopener noreferrer"`; don't embed or auto-fetch them.
  - Show a "Form & tips" action on exercise rows in the catalog, active workout, picker, and template preview.
  - Include links in the JSON backup through a format version bump, with validation limits.
  - Links work for user-created exercises as well as starter ones.
- **Pin GitHub Actions to commit SHAs (recommended by the security review, not blocking):** Pin `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages` in `.github/workflows/*.yml` to full commit SHAs instead of major-version tags.
- **Supersets:** Nice to have; can be done manually for now.
- **Exercise images and instruction ("?") pages:** Nice to have. There's no easy source for images, and user-added exercises would lack them; exercise reference links may cover most of the need.

## Open decisions
- Confirmed: React + TypeScript + Vite stack, hosted on GitHub Pages (`https://bcsotty.github.io/StrongAtHome/`, deployed from `master` via GitHub Actions with `strong-at-home` storage namespacing on the shared `bcsotty.github.io` origin).
- Data remains isolated on the iPhone for the first release; use CSV to view workout history on a computer and JSON for complete backup/restore.
- Bodyweight distinct mode (still open): whether bodyweight-only exercises should have a distinct measurement mode (still open; the current approach is `reps` or `time` with `Bodyweight` equipment and no load).
- Supported load increments/decimal precision and preferred default unit (currently kg by default, decimals displayed to 2 places; still to confirm).
