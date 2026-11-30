# Testing Guide

Read this guide before writing or updating tests in **Strong at Home** (React 19 + TypeScript + Vite PWA). Prefer targeted `grep` + line-range reads over opening whole files—several sources exceed 20 KB.

## 1. Commands

Vitest (`v5`) runs unit and component tests in a `jsdom` environment with `@testing-library/jest-dom/vitest` registered in `src/test-setup.ts` (`vite.config.ts:51-54`). Playwright (`@playwright/test`) runs end-to-end specs in `e2e/*.e2e.ts` (`playwright.config.ts:7-39`).

```powershell
# Full unit + component suite (vitest run)
npm test

# Single unit/component test file
npm test -- src/WorkoutLogger.test.tsx

# Single Vitest test by name substring / regex
npm test -- -t "announces a skipped rest"

# Full Playwright end-to-end suite (builds dist/ + serves vite preview on port 4175)
npm run test:e2e

# Single Playwright spec or project (iphone | desktop), optionally on a custom port
npx playwright test e2e/workout-flow.e2e.ts --project=iphone
$env:E2E_PORT = '4176'; npx playwright test e2e/workout-flow.e2e.ts --project=iphone

# Lint, typecheck (includes e2e/), and production PWA build
npm run lint
npx tsc -b
npm run build
```

**How `npm run test:e2e` runs (`playwright.config.ts:7-39`):**
- Reads `process.env.E2E_PORT ?? '4175'` (validated as an integer port `1..65535`), sets `use.baseURL` to `http://localhost:${port}/`, and starts `webServer` with `npm run build && npx vite preview --port ${port} --strictPort` (`reuseExistingServer: !process.env.CI`, `timeout: 120_000`). Override `E2E_PORT` (for example, `$env:E2E_PORT='4176'; npx playwright test ...`) when running against a dedicated port.
- **Port `4175` warning (`reuseExistingServer`):** Locally (`process.env.CI` unset), `reuseExistingServer` is `true`, so Playwright will silently run against whatever server is already listening on the configured port (such as a stale `vite preview` from an older branch or build) instead of rebuilding `dist/`. Always check that port `4175` (or your `E2E_PORT`) is free before running `npm run test:e2e` (for example, `Get-NetTCPConnection -LocalPort 4175 -ErrorAction SilentlyContinue`).
- `npm run build` runs `tsc -b && vite build`, and `tsconfig.json` includes `["src", "vite.config.ts", "e2e", "playwright.config.ts"]`—type errors or unused locals in `e2e/` fail both `npx tsc -b` and `npm run build`.
- Runs `e2e/**/*.e2e.ts` with `fullyParallel: true` across two projects: `iphone` (`devices['iPhone 13']` on Chromium) and `desktop` (`devices['Desktop Chrome']`).
- Locally (`process.env.CI` unset), `channel` is `'msedge'`, so Playwright uses the system Microsoft Edge without a separate browser download. In CI (`.github/workflows/ci.yml:24-25`), `channel` is `undefined` (`retries: 1`, `github` + `html` reporters) and the workflow runs `npx playwright install --with-deps chromium` before `npm run test:e2e`, uploading `playwright-report/` as an artifact.

Verified output (`b5aafc6`):

```text
> strongathome@0.0.0 test
> vitest run

 RUN  v5.0.5
 Test Files  60 passed (60)
      Tests  814 passed (814)

> strongathome@0.0.0 test:e2e
> playwright test

Running 322 tests using 16 workers
  22 skipped
  300 passed
```

All **22 skipped** runs are iPhone-only checks (`161` test definitions across `25` spec files × `2` projects = `322` runs) that skip themselves on the `desktop` project and run and pass on `iphone`:
- `e2e/accessibility-smoke.e2e.ts`: bottom-nav 44×44 CSS px target test (`1`)
- `e2e/uat-2-dashboard.e2e.ts`: two-column template card grid test (`1`)
- `e2e/uat-5-exercise-picker.e2e.ts`: no-overflow and ≥ 44px picker controls test (`1`)
- `e2e/uat-15-compact-sets.e2e.ts`: 375px compact-row layout audit in light and dark via `test.skip(({ isMobile }) => !isMobile, …)` (`2`)
- `e2e/uat-18-delete-data.e2e.ts`: "Delete all data" ≥ 44px target and ≥ 4.5:1 contrast audit in dark and light (`2`)
- `e2e/uat-19-cancel-workout.e2e.ts`: bottom "Cancel workout" scroll reachability above bottom nav (`1`)
- `e2e/uat-visual.e2e.ts`: 5 UAT screens plus 2 negative controls in light and dark themes (`14`)

## 2. Layout and Naming

Unit and component tests live alongside their sources as `src/**/*.test.ts` and `src/**/*.test.tsx` (shared setup in `src/test-setup.ts`, shared logger harness in `src/workoutLoggerTestKit.tsx`). End-to-end specs live in `e2e/*.e2e.ts` with shared drivers in `e2e/helpers.ts` and `e2e/uatHelpers.ts`.

> **Playwright spec naming:** Always name end-to-end files `e2e/*.e2e.ts` (never `*.test.ts` or `*.spec.ts`; UAT specs use `e2e/uat-*.e2e.ts` per [`docs/UAT.md`](UAT.md)). `playwright.config.ts` matches `**/*.e2e.ts` under `e2e/`, while `vite.config.ts` uses Vitest's default `include` glob (`**/*.{test,spec}.*`), keeping `npm test` from collecting Playwright files.

| Test file(s) | Coverage |
| --- | --- |
| `src/App.test.tsx`, `src/App.storageBlocked.test.tsx` | App shell, bottom nav, Home/Template/Workout routing, stats & recent sessions, theme toggle/persistence/`theme-color` meta, minimized workout bar, `StorageBlockedBanner` |
| `src/HomeDashboard.test.tsx`, `src/HomeDashboard.drag.test.tsx`, `src/useTemplateDrag.test.tsx`, `src/templateDrag.test.ts` | Quick start/resume, folder CRUD & collapse, template cards/menus, move sheet, preview dialog, last performed, long-press drag-and-drop & auto-scroll |
| `src/TemplateEditor.test.tsx`, `src/templateDraft.test.ts`, `src/templateFormat.test.ts` | Standalone template create/edit, inline `"New folder"`, optional blank set targets, picker integration, reorder/remove, truncation & target-set caps, card summaries |
| `src/ExercisePicker.test.tsx`, `src/ExerciseForm.test.tsx`, `src/ExerciseCatalog.test.tsx` | Searchable modal picker (`"Clear search"`, search focus retention, filters, sort, jump index, multi-select, `"Added"`, inline creation), exercise form & catalog CRUD |
| `src/WorkoutLogger.test.tsx`, `src/WorkoutLogger.finish.test.tsx`, `src/WorkoutHeader.test.tsx`, `src/WorkoutDetailsSheet.test.tsx` | Active workout container (`src/workoutLoggerTestKit.tsx`), sticky elapsed toolbar & `"Workout options"`, details sheet (`Default rest seconds` revert), incomplete/empty finish & cancel flows |
| `src/ExerciseSetCard.test.tsx`, `src/SetRow.test.tsx`, `src/RestRow.test.tsx`, `src/SwipeToDelete.test.tsx`, `src/workoutSetRows.test.ts` | Compact set table, inline blur/Enter commits, `✓` toggle, `±` load sign, inline rest edit, swipe-to-delete on sets & rests, set cap (`50`), `Previous` & row-draft formatting |
| `src/useWorkoutSets.test.tsx`, `src/useWorkoutSets.timers.test.tsx`, `src/useFinishWorkout.test.tsx`, `src/useSerialQueue.test.tsx`, `src/workoutEvents.test.ts` | Serialized set mutations (`useSerialQueue`), previous/bests enrichment, stopwatch & rest deadline integration, finish/discard/cancel state machine, workout-changed event bus |
| `src/ActiveTimerBanner.test.tsx`, `src/ActiveTimerBanner.requery.test.tsx`, `src/workoutTimerStorage.test.ts`, `src/restAlerts.test.ts`, `src/RestAlertSettings.test.tsx` | Event/visibility/deadline/5s requery, minimized workout bar (`Open workout …`, `Skip`, `+15s`), deadline range/pruning, Web Audio chime, background notifications & Settings toggles |
| `src/WorkoutHistory.test.tsx` | Completed workout list, detail view (`Duration`), workout/set editing, atomic set deletion & renumbering, workout deletion, exercise history |
| `src/SettingsPanel.test.tsx`, `src/SettingsPanel.deleteData.test.tsx`, `src/DeleteDataSection.test.tsx`, `src/storageErrors.test.tsx` | Load unit, default rest, theme radios, JSON/CSV export & reminder, import preview/merge/replace, storage persistence, `"Delete all data"`, `DatabaseBlockedError` store |
| `src/ConfirmDialog.test.tsx`, `src/Sheet.test.tsx`, `src/MenuButton.test.tsx`, `src/useFocusTrap.test.tsx`, `src/useScrollLock.test.tsx` | `useConfirm` modals, `Sheet`, `MenuButton`, focus containment & `restoreFocus` on disabled triggers, ref-counted backdrop scroll lock |
| `src/measurement.test.ts`, `src/relativeTime.test.ts`, `src/download.test.ts` | Measurement mode predicates, `formatLastPerformed` relative dates, Web Share / anchor file downloads |
| `src/storage/database.test.ts`, `src/storage/repository.test.ts`, `src/storage/setRepository.test.ts`, `src/storage/templateRepository.test.ts`, `src/storage/workoutSetLimits.test.ts`, `src/storage/resetData.test.ts` | DB v5 migration (`completedAt` backfill & blocked open), `WorkoutRepository`, `SetRepository` (planned/completed sets, `finishWorkout`, stale-tab guards), `TemplateRepository`, `50`/`500` set limits, `deleteAllData()` |
| `src/storage/backup.test.ts`, `src/storage/backupImportValidation.test.ts` | Backup `formatVersion` 1/2/3 parsing & backfill, byte/depth/record/text limits, post-merge limits, active-workout set/timestamp validation, CSV formatting & formula escaping |
| `src/domain/validation.test.ts`, `src/domain/clock.test.ts`, `src/domain/restTimer.test.ts`, `src/domain/workoutNames.test.ts`, `src/domain/loadInput.test.ts`, `src/domain/stats.test.ts`, `src/domain/starterExercises.test.ts`, `src/domain/ids.test.ts` | Set/workout/template/folder bounds, `formatClock`/`parseClock`, `computeActiveRest` & `spentDeadlineSetIds`, revised `autoWorkoutName` windows, `lb` rounding, Home stats, starter catalog, `createId()` |

### Playwright E2E Suite, `e2e/helpers.ts`, and `e2e/uatHelpers.ts`

| E2E file | Coverage |
| --- | --- |
| `e2e/helpers.ts` | Workout, navigation, clock, finish, context, and download drivers |
| `e2e/uatHelpers.ts` | Standalone Home dashboard, folder, template editor, preview, pointer/drag, and dialog drivers |
| `e2e/workout-flow.e2e.ts` | Start workout, log weighted/assisted reps & timed sets, mid-workout reload resume, Home stats & History isolation (`2` tests) |
| `e2e/backup-roundtrip.e2e.ts` | JSON & CSV download (`UTF-8` BOM + ASCII `-` loads) and full `Replace all` restore into a fresh browser context (`1` test) |
| `e2e/offline.e2e.ts` | Service worker registration/control, offline reload of app shell, and offline mid-workout persistence (`1` test) |
| `e2e/settings-theme.e2e.ts` | Dark/light radio toggle, `html[data-theme]`, dual `meta[name="theme-color"]` sync, and reload persistence (`2` tests) |
| `e2e/accessibility-smoke.e2e.ts` | ≥ 44×44 CSS px bottom-nav touch targets (`iphone` only) and finish dialog initial focus, `Tab`/`Shift+Tab` trap, `Escape` cancel, and focus return (`2` tests) |
| `e2e/uat-1-create-template.e2e.ts` | `UAT-1`: standalone template creation (signed load, timed set, reorder, zero workouts created), empty-name `role="alert"`, edit, duplicate, move to folder, delete (`6` tests) |
| `e2e/uat-2-dashboard.e2e.ts` | `UAT-2`: quick start, folder create/rename/delete-unfile/collapse (`aria-expanded`), counts, 2-column grid (`iphone` only), no overflow, card `…` menu focus (`10` tests) |
| `e2e/uat-3-auto-naming.e2e.ts` | `UAT-3` (revised): all 10 window-edge timestamps (`00:00`–`23:59`), no name prompt, `Workout details` rename across reload, Home/History display, template priority (`16` tests) |
| `e2e/uat-4-template-preview.e2e.ts` | `UAT-4`: preview dialog (`Close`, `Edit`, `Last performed`, `N × <exercise>` + body part), focus return, `Start workout`, per-template `Today` vs `Never`, `Resume current workout` (`8` tests) |
| `e2e/uat-5-exercise-picker.e2e.ts` | `UAT-5`: modal picker, search, Body part & Equipment filters, sort toggle (`aria-pressed`), letter groups & jump index, multi-select & `Added`, `Create “<query>”`, `Escape`, `iphone` 44px (`9` tests) |
| `e2e/uat-6-editor-new-folder.e2e.ts` | `UAT-6`: template editor `"New folder"` prompt, draft preservation, Cancel no-op, 60-char boundary, folder on Home after save (`6` tests) |
| `e2e/uat-7-picker-keyboard.e2e.ts` | `UAT-7`: search focus & query kept on result tap/click, `"Clear search"`, keyboard `Tab` + `Space` checkbox toggle (`3` tests) |
| `e2e/uat-8-optional-targets.e2e.ts` | `UAT-8`: blank reps/duration/load saved and counted in `"N ×"`, invalid entered `0` reps/duration still rejected (`4` tests) |
| `e2e/uat-9-finish-incomplete.e2e.ts` | `UAT-9`: `"Discard and finish"` drops unchecked sets & empty exercises, Cancel keeps workout, `"No completed sets"` → `"Discard workout"`, running stopwatch blocks finish (`5` tests) |
| `e2e/uat-10-dashboard-spacing.e2e.ts` | `UAT-10`: ≥ 16 px gap between templates section/grid and workout summary card at `375px` and `390px` in light and dark (`8` tests) |
| `e2e/uat-11-scroll-lock.e2e.ts` | `UAT-11`: wheel & CDP touch scroll locked behind preview, Move sheet, confirm dialog, and picker, with scroll offset restored on close (`4` tests) |
| `e2e/uat-12-workout-stopwatch.e2e.ts` | `UAT-12`: `0:00` → `m:ss` → `h:mm:ss` elapsed clock, sticky toolbar while scrolled, navigation & reload survival, History `"Duration … min"`, fresh clock on next workout (`7` tests) |
| `e2e/uat-13-rest-alerts.e2e.ts` | `UAT-13`: Web Audio chime at `0`, silent `Skip`, hidden `"Rest finished — <exercise>"` notification (installed iOS gate), Settings defaults & persistence (`6` tests) |
| `e2e/uat-14-minimized-workout.e2e.ts` | `UAT-14`: minimized bar on non-workout tabs, workout name/elapsed/rest display, tap to reopen workout, inline `Skip` and `+15s`, hidden after finish (`6` tests) |
| `e2e/uat-15-compact-sets.e2e.ts` | `UAT-15`: compact columns & inputs, `✓` toggle, inline rest edit & `Escape`, menu & swipe delete on sets/rests, `+ Add Set (m:ss)`, `±` load sign, ↑/↓ reorder, `iphone` 375px audit (`15` tests) |
| `e2e/uat-16-previous-prefill.e2e.ts` | `UAT-16`: per-set `Previous` values (`+kg/lb × reps`, `m:ss`, `—`), row seeding & prefill from previous session or template targets, partial previous session handling (`7` tests) |
| `e2e/uat-17-template-drag.e2e.ts` | `UAT-17`: 450ms hold lift & drop onto expanded/collapsed folders and empty `My templates`, `Escape` cancel, tap-to-preview & scroll preserved, `"Move to folder"` menu (`8` tests) |
| `e2e/uat-18-delete-data.e2e.ts` | `UAT-18`: Settings `"Delete all data"` Cancel & focus return, `"Delete everything"` wipe + reload + offline survival, card layout, `iphone` 44px & contrast audit (`5` tests) |
| `e2e/uat-19-cancel-workout.e2e.ts` | `UAT-19`: cancel workout from bottom button and `"Workout options"` menu (confirm deletes records & hides bar, History untouched; Cancel keeps workout), `iphone` scroll reachability (`6` tests) |
| `e2e/uat-visual.e2e.ts` | `iphone`-only light & dark audit of 5 UAT surfaces (Home dashboard, Template preview, Template editor, Exercise picker, Card actions menu) + 2 negative controls per theme (`14` tests) |

**Helper exports & UAT patterns:**
- **`e2e/helpers.ts` exports (`lines 9-203`):**
  - Navigation & exercises: `NavLabel`, `benchPress`, `plank`, `escapeRegExp`, `navButton`, `openNav`, `goHome`.
  - Workout screen & header: `workoutTitle` (`h1#workout-title`), `finishButton` (`Finish workout`), `startEmptyWorkout`, `resumeWorkout`, `openWorkoutOptions(page, item)`, `finishWorkout` (confirms `Finish workout`, `Discard and finish`, or `Discard workout`), `completeBenchWorkout`, `openFirstHistoryWorkout`.
  - Compact set & rest rows: `exerciseCard`, `addExercise`, `addSetButton`, `addSet`, `completeToggles`, `loggedSets`, `completeToggle`, `setField` (`'Reps' | 'Time'`), `loadField`, `restRow`, `logRepsSet`, `logTimedSet`.
  - Clock, context & downloads: `pinClock(page, time)` (installs and pauses 1 s later—workout screen only), `setClockStart(page, time)` (installs at `time` and lets the clock run), `contextOptionsFor(testInfo)`, and `readDownloadText(download)` (`ignoreBOM: true`).
- **`e2e/uatHelpers.ts` exports (`lines 11-265`):**
  - Types & constants: `benchPress`, `plank`, `TemplateSetSpec`, `TemplateExerciseSpec`, `TemplateSpec`, `Point`, `DragPointer`, `escapeRegExp`.
  - Home, folders & templates: `openHome`, `goHome`, `openHistory`, `expectNoWorkoutCreated`, `templateButton`, `templateListItem`, `folderToggle`, `chooseCardAction`, `chooseFolderAction`, `createFolder`, `addExercisesFromPicker`, `fillExercise`, `createTemplate`, `openPreview`, `startFromPreview`, `activeWorkoutHeading`, `completeTemplateWorkout`.
  - Dialogs, scroll & pointer gestures: `fillInAppPrompt`, `confirmInAppDialog`, `pageScrollY`, `openPointer(page, touch)` (mouse events on `desktop`, CDP `Input.dispatchTouchEvent` on `iphone`). `e2e/uatHelpers.ts` intentionally avoids importing `e2e/helpers.ts` so changes to one helper file do not ripple into the other.
- **Deterministic local clock (`setClockStart` vs `pinClock`):** Pair `test.use({ timezoneId: 'America/New_York' })` with `await setClockStart(page, time)` before `page.goto('/')` for deterministic local-hour naming and timer tests (`e2e/uat-3-auto-naming.e2e.ts`, `e2e/uat-13-rest-alerts.e2e.ts`, `e2e/uat-14-minimized-workout.e2e.ts`); only use `pinClock` when freezing exact workout-header elapsed reads without reading the minimized bar or Settings (`e2e/uat-12-workout-stopwatch.e2e.ts`).
- **In-page visual & accessibility audit (`e2e/uat-visual.e2e.ts:29-140`, `e2e/uat-18-delete-data.e2e.ts:190-245`):** Runs on the `iphone` project across light and dark themes via `page.evaluate(...)`, asserting zero horizontal overflow, WCAG AA text contrast (`4.5:1` normal, `3:1` large text, supporting `rgb()`/`rgba()` and Chromium `color(srgb …)`), and ≥ `44×44` CSS px touch targets (or ≥ `44` px tall when ≥ `80%` viewport width) with label-aware hit boxes (WCAG 2.5.8) and negative controls.

## 3. IndexedDB Isolation

`openWorkoutDatabase(name)` caches open `idb` connections by name in an in-memory `Map` (`src/storage/database.ts:4, 46-95`). Every IndexedDB test file must polyfill IndexedDB and isolate connections:

1. Put `import 'fake-indexeddb/auto'` on line 1 of the test file.
2. Create an isolated repository per test with a unique database name: `new WorkoutRepository(name)`.
3. In `afterEach`, run `cleanup()`, close the cached connection via `await closeWorkoutDatabase(name)`, delete the database with `indexedDB.deleteDatabase(name)`, and clear `localStorage` if used.

Pattern for component/repository tests (see `src/WorkoutLogger.test.tsx:1-28` and `src/ActiveTimerBanner.test.tsx:1-25`):

```ts
import 'fake-indexeddb/auto'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { closeWorkoutDatabase } from './storage/database'
import { WorkoutRepository } from './storage/repository'

let databaseName = ''
let repository: WorkoutRepository

afterEach(async () => {
  cleanup()
  localStorage.clear()
  if (databaseName) {
    await closeWorkoutDatabase(databaseName)
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
    })
  }
  vi.restoreAllMocks()
})

// Inside each test / helper:
databaseName = `feature-ui-${Date.now()}-${Math.random()}`
repository = new WorkoutRepository(databaseName)
```

**`App` tests (`src/App.test.tsx:1-22`):** `<App />` uses the module singleton `workoutRepository`, which opens default `DATABASE_NAME` (`'strong-at-home'`, `src/storage/database.ts:4`). In `App.test.tsx`, seed via `workoutRepository`, call `localStorage.clear()`, `await closeWorkoutDatabase()`, and `indexedDB.deleteDatabase(DATABASE_NAME)` in `afterEach`.

## 4. Rendering Components

Stateful feature views and modals accept an optional `repository?: WorkoutRepository` prop (defaulting to `workoutRepository`) so tests can inject an isolated `WorkoutRepository`:

- **`HomeDashboard`** (`src/HomeDashboard.tsx:18-24`):
  `{ repository?: WorkoutRepository; onOpenWorkout: () => void; onCreateTemplate: () => void; onEditTemplate: (templateId: string) => void }`
- **`TemplateEditor`** (`src/TemplateEditor.tsx:63-68`):
  `{ repository?: WorkoutRepository; templateId?: string; onSaved: (template: WorkoutTemplate) => void; onCancel: () => void }`
- **`ExercisePicker`** (`src/ExercisePicker.tsx:9-18, 53`):
  `{ repository?: WorkoutRepository; title?: string; disabledExerciseIds?: string[]; onAdd: (exercises: Exercise[]) => void; onClose: () => void }`
- **`WorkoutLogger`** (`src/WorkoutLogger.tsx:28-31`):
  `{ repository?: WorkoutRepository; onExit: () => void }` (sessions are started on Home via `HomeDashboard` or `repository.startOrResumeWorkout()` before mounting `WorkoutLogger`; `src/workoutLoggerTestKit.tsx` provides `useIsolatedRepository`, `openWorkout`, `addViaPicker`, `rowControl`, `checkbox`, `confirmDialog`, `openMenu`, `finishedHistory`, and `statusText` for logger tests)
- **`WorkoutHistory`** (`src/WorkoutHistory.tsx:100-104`):
  `{ repository?: WorkoutRepository; initialWorkoutId?: string; onStartWorkout?: () => void }`
- **`SettingsPanel`** (`src/SettingsPanel.tsx:12-17, 75`) & sub-sections:
  `SettingsPanelProps = { repository?: WorkoutRepository; theme: ThemePreference; onThemeChange: (theme: ThemePreference) => void; onDataChanged?: () => void }`; embeds `<RestAlertSettings />` and `<DeleteDataSection repository={repository} reload={...} />`
- **`ExerciseCatalog`** (`src/ExerciseCatalog.tsx:36`):
  `{ repository?: WorkoutRepository }`
- **`ActiveTimerBanner`** (`src/ActiveTimerBanner.tsx:45-49`):
  `{ repository?: WorkoutRepository; activePage: string; onOpenWorkout: () => void }` (pass `activePage="Workout"` when testing the workout page, or `"Home"` / `"History"` / `"Exercises"` / `"Settings"` to render the visible minimized bar)
- **`StorageBlockedBanner`** (`src/StorageBlockedBanner.tsx:5`):
  `{ reload?: () => void }` (subscribes to `reportStorageError` / `dismissStorageBlocked` in `src/storageErrors.ts`)

**`App` wiring (`src/App.tsx:28-183`):** `<App />` takes no props, reads/writes the initial theme in `localStorage` (`'strong-at-home-theme'`) and IndexedDB preferences, updates `document.documentElement.dataset.theme` and `meta[name="theme-color"]`, renders `<StorageBlockedBanner />`, switches between `'Home'` (`HomeDashboard`), `'Template'` (`TemplateEditor`), `'History'`, `'Exercises'`, `'Settings'`, and `'Workout'` (`WorkoutLogger`), and mounts `<ActiveTimerBanner activePage={activePage} onOpenWorkout={() => setActivePage('Workout')} />` persistently outside the page switch.

## 5. Locator Conventions and Key Accessible Names

### Home Dashboard, Folders, Drag & Template Preview (`src/HomeDashboard.tsx`, `src/TemplateCard.tsx`, `src/TemplateFolderSection.tsx`, `src/TemplatePreview.tsx`, `src/MoveTemplateSheet.tsx`)
- **Quick start (`HomeDashboard.tsx:96-112`):** `"Start an empty workout"` when no session is active (`disabled` until initial dashboard data loads), or `"Resume workout"` (`aria-describedby` pointing to the active workout's display name) when an unfinished workout exists.
- **Templates header (`HomeDashboard.tsx:115-121`):** heading `"Templates"`, `"New folder"` (opens in-app prompt dialog `"New folder"` with input `"Folder name"` and button `"Create folder"`), and `"+ Template"` (opens `TemplateEditor`).
- **Folder sections & drag targets (`TemplateFolderSection.tsx`, `HomeDashboard.tsx:127-153`):**
  - Collapsible toggle button named `"<Folder> (<count>)"` (or `"My templates (<count>)"` for unfiled templates; `"My templates (0)"` also renders while a template drag is active) with `aria-expanded` (`true`/`false`).
  - Template cards carry `data-template-id`, folder sections carry `data-drop-folder-id` (`""` for unfiled), and lifting a card sets `html.is-dragging-template` and renders `[data-drag-ghost]`; dropping announces `"Moved <Template> to <Folder | My templates>"` in `role="status"`.
  - Folder `"…"` `MenuButton`: button `aria-label="Actions for folder <Folder>"` (`aria-haspopup="menu"`, `aria-expanded`) opening `role="menu"` `"Actions for folder <Folder>"` with `menuitem`s `"Rename"` and `"Delete"` (`Escape` closes and returns focus to the trigger).
- **Template cards (`TemplateCard.tsx`):**
  - Full-card primary button named after the template (`<Template>`), `aria-describedby` the exercise summary and `"Last performed: <relative date | Never>"`.
  - Card `"…"` `MenuButton`: button `aria-label="Actions for <Template>"` opening `role="menu"` `"Actions for <Template>"` with `menuitem`s `"Edit"`, `"Duplicate"`, `"Move to folder"`, and `"Delete"`.
  - `"Move to folder"` opens `MoveTemplateSheet` (`role="dialog"` named `"Move <Template>"`, `"Close"`, list `"Folders"` with `"My templates"` and folder buttons, `aria-current="true"` on the current location).
- **Template preview dialog (`TemplatePreview.tsx`, `Sheet.tsx`):**
  - `role="dialog"` (`aria-modal="true"`) named `<Template>`, header `"Close"` and `"Edit"` buttons, `"Last performed: <relative date | Never>"`, list `"Exercises"` with `"N × <exercise name>"` and body part underneath, and footer primary button `"Start workout"` (replaced by `"Resume current workout"` plus explanatory copy when another workout is already in progress).

### Template Editor (`src/TemplateEditor.tsx`)
- **Form & header (`lines 82-128`):** `h1` `"New template"` (creating) or `"Edit template"` (editing), `"Template name"` input (`maxLength={80}`, `aria-invalid` on name error), `"Folder"` select (`"No folder"` plus folder options) paired with inline `"New folder"` button (opens prompt `"New folder"` → `"Folder name"` → `"Create folder"`, selecting the created folder while preserving the draft; folder validation errors render in `role="alert"`), `"Add exercises"` button (opens `ExercisePicker`), validation error list in `role="alert"`, and `"Cancel"` / `"Save template"` buttons.
- **Per-exercise group (`lines 14-60`):** `article` with `role="group"` named `<Exercise>`, reorder/remove buttons `"Move <Exercise> up"`, `"Move <Exercise> down"`, and `"Remove <Exercise>"`, per-set `<fieldset>` with visually hidden `<legend>` `"<Exercise> — set N"` (optional `Reps`, `Duration (sec)`, `Load (<unit>)`, and `"Remove set N of <Exercise>"` when >1 set), `"Add set to <Exercise>"` (`disabled` at `50` sets), and `"Rest after each set (sec)"`.

### Exercise Picker (`src/ExercisePicker.tsx`, `src/PickerSearch.tsx`)
- **Dialog & header (`ExercisePicker.tsx:167-205`):** `role="dialog"` (`aria-modal="true"`) named `"Add exercises"` (switches its `aria-labelledby` heading to `"New exercise"` while the inline `ExerciseForm` is open; `Escape` exits the inline form back to the picker list before dismissing the dialog), `"Close"`, `"New"`, and `"Add"` / `"Add (n)"` (`disabled` when `0` exercises are selected).
- **Search, filters & navigation (`PickerSearch.tsx:10-39`, `ExercisePicker.tsx:207-227`):** searchbox `"Search exercises"`, conditional button `"Clear search"` (`onMouseDown` `preventDefault()` clears the query without blurring the searchbox), selects `"Body part"` (`"Any body part"` + categories) and `"Equipment"` (`"Any equipment"` + `Dumbell` / `Barbell` / `Bodyweight`), sort toggle button `"Sort Z to A"` / `"Sort A to Z"` (`aria-pressed={descending}`), and `<nav aria-label="Jump to letter">` with letter links (`A`–`Z`, `#`).
- **Results & inline creation (`ExercisePicker.tsx:229-277`):** screen-reader result count (`role="status"`), letter-grouped checkboxes named `<Exercise>` inside `<label class="picker-row">` (`onMouseDown` `preventDefault()` while the searchbox is focused keeps focus and the keyboard in `"Search exercises"`; `aria-describedby` body part/equipment and `"Added"` when already present and `disabled`), and empty-search button `"Create “<query>”"` (pre-fills `ExerciseForm` and auto-selects the saved exercise).

### Compact Workout Screen (`src/WorkoutLogger.tsx`, `src/WorkoutHeader.tsx`, `src/WorkoutDetailsSheet.tsx`, `src/ExerciseSetCard.tsx`, `src/SetRow.tsx`, `src/RestRow.tsx`, `src/SwipeToDelete.tsx`)
- **Header, sticky toolbar & page controls (`WorkoutHeader.tsx:41-75`, `WorkoutLogger.tsx:140-182`):**
  - Sticky `.workout-toolbar`: decorative `.workout-toolbar-time` (`aria-hidden="true"`, `m:ss` or `h:mm:ss`) and button `aria-label="Finish workout"` (visible text `"Finish"`).
  - Title block: `<h1 id="workout-title">` (`displayWorkoutName(workout)`), `MenuButton` `aria-label="Workout options"` (`menuitem`s `"Edit name & notes"`, `"Save as template"`, and destructive `"Cancel workout"` while active; `"Save as template"` when finished), formatted start date, and elapsed line (`Elapsed time <m:ss | h:mm:ss>` while active, or `Completed · <clock>` when finished).
  - Page controls: `"← Home"`, `"Add exercises"` (opens `ExercisePicker`; pending additions in `addingExerciseIds` show disabled as `"Added"` if reopened immediately), polite `<div role="status">` feedback, and bottom `<CancelWorkoutButton />` (`"Cancel workout"`, `.workout-cancel-button`).
- **Workout details sheet (`WorkoutDetailsSheet.tsx:24-82`):**
  - Opened via `"Workout options"` → `"Edit name & notes"`: `Sheet` `role="dialog"` named `"Workout details"` with `"Close"`, `"Save"`, `"Workout name Optional"` (`maxLength={80}`), `"Workout notes Optional"` (`maxLength={1000}`), and `aria-label="Default rest seconds"` (`0..3600`; invalid edits revert to the stored value on blur/submit and show `role="alert"`).
- **Exercise set cards & compact rows (`ExerciseSetCard.tsx:47-112`, `SetRow.tsx:42-72`, `RestRow.tsx:19-83`):**
  - Card header: `<h2><Exercise></h2>`, `"Move <Exercise> up"`, `"Move <Exercise> down"`, and `MenuButton` `aria-label="Actions for <Exercise>"` (`menuitem` `"Remove exercise"`).
  - Decorative column bar (`.set-columns`, `aria-hidden="true"`): `Set`, `Previous`, `<unit>` (load modes), `Reps` / `Time`, `✓`.
  - Per-set row (`SetRow.tsx`, `.swipe-row`):
    - Set-number `MenuButton`: `aria-label="Set <N> options for <Exercise>"` (visible text `<N>`) with `menuitem`s `"Toggle load sign (±)"` (load modes only), `"Remove rest timer"` / `"Add rest timer"`, and `"Delete set"`.
    - Previous cell: `.set-previous` (`<span class="sr-only">Previous: </span><value | —>`).
    - Inline inputs (`type="text"`, commit on `blur` or `Enter`): `aria-label="Load (<kg|lb>) for set <N> of <Exercise>"`, `aria-label="Reps for set <N> of <Exercise>"`, and `aria-label="Time for set <N> of <Exercise>"` (accepts `m:ss`, `h:mm:ss`, or whole seconds via `parseClock`), with per-row `<p class="set-error" role="alert">`.
    - Completion toggle: `<button aria-pressed={completed} aria-label="Complete set <N> of <Exercise>">` (`✓`).
    - Swipe action (`SwipeToDelete.tsx`): swiping `.swipe-row` left reveals `<button aria-label="Delete set <N> of <Exercise>">` (`inert` and `aria-hidden` until swiped open; `Escape` closes).
    - When `finished` is `true` (in-session finished view), rows render read-only as `role="group" aria-label="Set <N> of <Exercise>"` with static text values.
  - Rest row (`RestRow.tsx`):
    - `<button aria-label="Rest after set <N> of <Exercise>: <m:ss>">` (appends `", <m:ss> remaining"` while counting down). Tapping opens `<input aria-label="Rest after set <N> of <Exercise>">` (`Enter` or `blur` commits `0..3600`s, `Escape` cancels and restores focus to the rest button).
    - Wrapped in `SwipeToDelete` with `aria-label="Remove rest after set <N> of <Exercise>"`.
  - Timed exercise stopwatch & card footer (`ExerciseSetCard.tsx:100-110`):
    - Stopwatch toggle (time modes only): `aria-label="Start stopwatch for <Exercise>"` / `"Stop stopwatch for <Exercise>"` (stopping writes elapsed `m:ss` into the first incomplete row without completing it; finishing a workout while a stopwatch runs is blocked with `"Stop the running stopwatch before finishing this workout."`).
    - Add-set button: `aria-label="Add set to <Exercise>"` (visible text `+ Add Set (<m:ss>)`, `disabled` at `50` sets with `aria-describedby` `"Limit of 50 sets."`).
- **Unit-test helper pattern (`src/workoutLoggerTestKit.tsx:48-68`):**
  ```ts
  await openWorkout()
  await addViaPicker(BENCH) // waits for "Set 1 options for Barbell bench press"
  fireEvent.change(screen.getByRole('textbox', { name: rowControl('Reps', 1, 'Barbell bench press') }), { target: { value: '8' } })
  fireEvent.click(checkbox(1, 'Barbell bench press'))
  ```

### Navigation & App Banners (`src/App.tsx`, `src/StorageBlockedBanner.tsx`)
- `<nav aria-label="Main navigation">` contains four buttons: `"Home"`, `"History"`, `"Exercises"`, `"Settings"` (`aria-current="page"` marks the active screen).
- Workout is not a bottom-nav tab; open it from Home via `"Start an empty workout"`, `"Resume workout"`, or a template preview's `"Start workout"`, or from other tabs via `"Open workout <name>"` in `ActiveTimerBanner` (`"Start a workout"` in empty History navigates to Home).
- Header theme toggle: `"Switch to dark theme"` / `"Switch to light theme"` with `aria-pressed`.
- `StorageBlockedBanner` (`src/StorageBlockedBanner.tsx`): app-wide `role="alert"` with `"Reload"` and `"Dismiss"` when `DatabaseBlockedError` is reported.

### Settings (`src/SettingsPanel.tsx`, `src/RestAlertSettings.tsx`, `src/DeleteDataSection.tsx`)
- **Preferences (`SettingsPanel.tsx:274-319`, `RestAlertSettings.tsx:48-78`):** `"Load unit"`, `"Default rest between sets (seconds)"`, `"Save rest time"`, fieldset `"Theme"` (`"Light"` / `"Dark"` radios), and `"Rest timer alerts"` (`"Rest timer sound"` checkbox, `"Test sound"` button, and `"Rest timer notifications"` checkbox with `aria-describedby="rest-alert-notifications-help"`).
- **Backup & restore (`SettingsPanel.tsx:321-377`):** `"Download backup (JSON)"`, `"Download workout history (CSV)"`, file input `"Choose backup file"`. Selecting a valid backup reveals `"Import preview"` with `"Merge into this device"`, `"Replace all"`, and `"Cancel import"`.
- **Your data & Delete all data (`SettingsPanel.tsx:379-396`, `DeleteDataSection.tsx:35-42`):** `<section aria-labelledby="settings-data-title">` (`role="region"` named `"Your data"`), `"Keep data on this device"` (when `navigator.storage.persist` is available and not yet granted), muted copy `"Removes every workout, template, folder, custom exercise and setting from this device…"`, and `"Delete all data"` button (opens confirm dialog `"Delete all data?"` with destructive `"Delete everything"` and `"Cancel"`).

### History (`src/WorkoutHistory.tsx`)
- **List (`lines 145-185`):** `h1` `"History"`, `listitem` cards with workout title (`displayWorkoutName(workout)`—stored name or local start-time auto-name fallback), duration (`"N min"`), `"N exercise(s) · M set(s)"`, and exercise names.
- **Detail (`lines 285-450`):** `<dl>` with `"Duration"` (`"N min"`), back button (`"← Back to history"` or `"← Back to exercise history"`), `"Edit workout details"` (`"Workout name"`, `"Workout notes"`, `"Save details"`, `"Cancel"`), `"Delete workout"`, exercise heading buttons (`<Exercise>`) that open Exercise History (`"← Back to workout"`), and set row buttons `aria-label="Edit set N of <Exercise>"` / `aria-label="Delete set N of <Exercise>"`.
- **History set editor (`lines 195-245`):** Renders a `<form>` (not a `<fieldset>`), with labels `Reps`, `Duration (seconds)`, `Load adjustment (kg)` / `Load adjustment (lb)`, `Rest after (seconds)`, `Notes`, and buttons `"Save set"` / `"Cancel"`.

### Signed Loads: UI vs CSV
- **UI (`formatLoad` in `src/domain/units.ts:14-22`):** Positive values prefix `+` (`+20 kg`), zero has no sign (`0 kg`), `undefined` renders `'—'`, and negative (assistance) values use Unicode minus **U+2212** (`−10 kg`, `\u2212`), **not** ASCII `-` (compact set inputs edit plain signed numbers such as `20` or `-20`, while `Previous` cells format loads via `formatLoad`).
- **CSV (`buildWorkoutCsv` in `src/storage/backup.ts:380-402`):** Exports only sets with `completedAt !== undefined` in completed workouts; numeric load cells use standard JS number formatting with ASCII `-` (e.g. `-10`). Formula-injection quoting (`'` prefix) applies only to string cells, not numeric load values.

### Status vs Alert Roles
- **`WorkoutLogger` & `SetRow`:** `WorkoutLogger` renders session confirmations, discard summaries, and general errors inside `<div role="status">` (`WorkoutLogger.tsx:167-170`) and uses `role="alert"` only if initial load fails with no active workout (`line 130`), while per-row validation/save errors in `SetRow` render in `<p className="set-error" role="alert">` (`SetRow.tsx:69`).
- **`HomeDashboard`**, **`TemplateEditor`**, **`WorkoutDetailsSheet`**, and **`ExercisePicker`**: Use `role="status"` for loading/result-count/drag-move states and `role="alert"` for load, folder, target-set truncation, and validation errors.
- **`SettingsPanel`**, **`RestAlertSettings`**, & **`DeleteDataSection`**: Use `role="alert"` for errors/blocked permissions and `role="status"` for save/export/import/persistence confirmations.
- **`WorkoutHistory`**, **`ExerciseCatalog`**, & **`ExerciseForm`**: Use `role="status"` for `"Loading…"` states and `role="alert"` for load, action, and form errors.
- **`ActiveTimerBanner`** (`line 179`) & **`StorageBlockedBanner`**: `ActiveTimerBanner` mounts `<div className="sr-only" role="status">` for screen-reader timer transitions; `StorageBlockedBanner` mounts `<div className="storage-banner" role="alert">`.

## 6. In-App Dialogs, Scroll Lock, and Focus Return (`useConfirm`, `useScrollLock`, `useFocusTrap`)

`useConfirm()` in `src/ConfirmDialog.tsx` replaces `window.confirm` and `window.prompt`—stubbing browser globals will have no effect.

- Renders `<div role="dialog" aria-modal="true" aria-labelledby={titleId}>` where `<h2>` provides the dialog's accessible name.
- Initial focus lands on `"Cancel"` (confirm) or the `<input type="text">` (prompt). `Escape` or backdrop `mouseDown` cancels.
- **Finish & cancel dialog titles (`src/useFinishWorkout.ts:20-66`):**
  - All sets checked: `"Finish this workout?"` (`"Finish workout"` / `"Cancel"`)
  - Unchecked sets remaining: `"Finish with N incomplete set(s)?"` (`"Discard and finish"` / `"Cancel"`)
  - Zero completed sets: `"No completed sets"` (`"Discard workout"` / `"Cancel"`)
  - Cancel workout: `"Cancel this workout?"` (`"Cancel workout"` / `"Cancel"`)
- **`restoreFocus` on busy triggers (`src/useFocusTrap.ts:34-54`):** Async confirm handlers often keep the trigger button `disabled` until the promise settles after dialog unmount. If `opener` is `:disabled` on close, `restoreFocus` observes `disabled` via `MutationObserver` (up to `3000` ms) and focuses it once re-enabled unless the user moves focus elsewhere first.
- **`useScrollLock` (`src/useScrollLock.ts:1-38`):** `ConfirmDialog`, `Sheet`, and `ExercisePicker` pin `document.body` (`position: fixed; top: -<scrollY>px`) via a ref-counted lock and restore `window.scrollTo(0, savedScrollY)` when the last modal closes. Note that `jsdom` logs `"Not implemented: Window's scrollTo() method"` to stderr during Vitest runs—this is expected and harmless.

## 7. Timers, Alerts, and the Minimized Workout Bar

- **`completedAt`-based active rest (`src/domain/restTimer.ts:27-68`):**
  - `computeActiveRest({ entries, sets, now, storedDeadline })` finds the latest set with `completedAt !== undefined` (ignoring planned rows and corrupt future timestamps `> now + MAX_FUTURE_SKEW_MS`, `60_000` ms).
  - Effective rest duration is `set.restSecondsAfter ?? entry.defaultRestSeconds`; `0` or `undefined` starts no rest.
  - On the workout screen, `useActiveRest` (`src/useActiveRest.ts`) memoizes `computeActiveRest` per set/entry/`onWorkoutChanged` update and only compares `endsAt > now` on the 250 ms render tick.
- **Stored timer keys, range validation & cleanup (`src/domain/timers.ts`, `src/workoutTimerStorage.ts`, `src/domain/restTimer.ts:62-75`):**
  - `stopwatchStorageKey(workoutExerciseId)` → `` `strong-at-home-stopwatch:${workoutExerciseId}` ``: `readStopwatch` ignores values `> now + 60_000` ms or older than `MAX_STOPWATCH_AGE_MS` (`24` hours).
  - `restTimerStorageKey(setId)` → `` `strong-at-home-rest-timer:${setId}` ``: written **only** when the user taps `Skip` (`Date.now()`) or `+15s` (`endsAt + 15_000`). `readRestDeadline` ignores values `> now + MAX_REST_AHEAD_MS` (`2` hours), and `computeActiveRest` ignores deadlines `< completedAt` so unchecking and re-checking starts a fresh rest.
  - Cleanup: `spentDeadlineSetIds` removes deadlines once a set is unchecked or both the stored deadline and natural rest end have passed; `useWorkoutSets` calls `clearRestDeadline` on uncheck, set delete, or rest removal; and `ActiveTimerBanner` runs `pruneRestDeadlines(liveSetIds)` on initial load to clean up orphaned keys from deleted sets/workouts.
- **Event-driven requery in `ActiveTimerBanner` (`src/ActiveTimerBanner.tsx:58-123`, `src/workoutEvents.ts`):**
  - `useWorkoutSets` and `adjustRestTimer` call `notifyWorkoutChanged()` whenever sets or rest deadlines change.
  - `ActiveTimerBanner` re-queries IndexedDB on mount, on `onWorkoutChanged`, on `document` `visibilitychange` (`'visible'`), via a `setTimeout` aimed right at `rest.endsAt - now + 25` ms (capped at `MAX_TIMEOUT_MS = 60_000` ms), and every `SAFETY_NET_MS = 5_000` ms; the visible clock ticks every `250` ms while a workout is active.
  - Screen-reader `<div className="sr-only" role="status">` announces state transitions only: `"Stopwatch started for <Exercise>"`, `"Stopwatch stopped for <Exercise>"`, `"Rest started for <Exercise>, <duration>"`, `"Rest extended by 15 seconds, <duration> remaining"`, `"Rest skipped"`, and `"Rest finished for <Exercise>"` (timers already running on mount are silent, and skipping/unchecking/finishing suppresses `"Rest finished"`).
- **Rest chime & background notifications (`src/restAlerts.ts`, `src/restAlertPreferences.ts`):**
  - Device-local `localStorage` keys (not exported in backups): `REST_SOUND_STORAGE_KEY = 'strong-at-home-rest-sound'` (default `true`; only `'false'` disables) and `REST_NOTIFICATIONS_STORAGE_KEY = 'strong-at-home-rest-notifications'` (default `false`; only `'true'` enables).
  - `installRestAudioUnlock()` unlocks the shared `AudioContext` on the first `pointerdown` or `keydown` gesture.
  - `alertRestFinished(rest, now)` deduplicates alerts in an in-memory `Set` keyed by `` `${rest.setId}:${rest.endsAt}` `` (so `+15s` produces a new `endsAt` and alerts again). When visible and `now - rest.endsAt <= STALE_ALERT_MS` (`5_000` ms), it plays the two-tone chime (`playRestChime`, 2 oscillators) and calls `navigator.vibrate`. When `document.visibilityState === 'hidden'`, `now - rest.endsAt <= STALE_NOTIFICATION_MS` (`120_000` ms), notifications are enabled, and `Notification.permission === 'granted'`, it shows `"Rest finished — <Exercise>"` via `ServiceWorkerRegistration.showNotification` (falling back to `new Notification`).
  - On iOS, `notificationAvailability()` returns `'needs-install'` unless `navigator.standalone === true` or `(display-mode: standalone)` matches; stub `navigator.standalone = true` via `page.addInitScript` in Playwright specs testing notifications on the `iphone` project (`e2e/uat-13-rest-alerts.e2e.ts:81-85`).
- **Minimized workout bar (`src/ActiveTimerBanner.tsx:157-209`):**
  - Rendered as `<aside className="timer-bar" aria-label="Active workout timers">` whenever an active workout exists and `activePage !== 'Workout'`, setting `html.has-timer-bar` and `--timer-bar-height` via `ResizeObserver`.
  - Renders `<button className="timer-bar-open" aria-label="Open workout <workoutName>">`, `.timer-bar-name`, `.timer-bar-elapsed`, active stopwatches, and active rest with `aria-label="Skip rest timer"` (`Skip`) and `aria-label="Add 15 seconds to rest timer"` (`+15s`).
- **Real timers in Vitest (avoid `vi.useFakeTimers` with IndexedDB):**
  - `fake-indexeddb` schedules async work via timers; enabling `vi.useFakeTimers()` in IndexedDB tests stalls promises. Mock `Date.now` or seed timestamps just ahead of `Date.now()` with `waitFor`, reserving `vi.useFakeTimers()` for pure non-IndexedDB modules (`src/download.test.ts`, `src/restAlerts.test.ts`, `src/useTemplateDrag.test.tsx`).

## 8. Domain and Backup Limits

Test boundary conditions against exported constants rather than hardcoded magic numbers:

- **Domain validation (`src/domain/validation.ts:21-34`, `src/storage/workoutSetLimits.ts`):**
  - `MAX_REPS = 10_000` (whole integer `1..10_000`; optional when `SetEntry.completedAt === undefined` or in `TemplateSetTarget`)
  - `MAX_DURATION_SECONDS = 86_400` (whole integer `1..86_400`; optional on planned rows and template targets)
  - `MAX_REST_SECONDS = 86_400` (whole integer `0..86_400` in domain/backup; inline `RestRow` editor caps edits at `3_600`)
  - `MAX_DEFAULT_REST_SECONDS = 3_600` (whole integer `0..3_600` in `saveDefaultRestSeconds`, `SettingsPanel`, and `WorkoutDetailsSheet`; imported legacy preferences above `3_600` clamp to `3_600`)
  - `MAX_SETS_PER_WORKOUT_EXERCISE = 50`, `MAX_SETS_PER_WORKOUT = 500` (enforced across `SetRepository`, `workoutSetup.ts`, `ExerciseSetCard`, and active-workout backup imports)
  - `MAX_ORDER = 100_000` (whole integer `0..100_000`; `createTemplateFolder` reindexes existing folders to `0..n-1` on overflow)
  - `MAX_LOAD_ADJUSTMENT_KG = 2_000` (finite number in `[-2_000, 2_000]` kg)
  - `MAX_TEMPLATE_NAME_LENGTH = 80`, `MAX_FOLDER_NAME_LENGTH = 60`
  - `MAX_TEMPLATE_EXERCISES = 50`, `MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE = 50`, `MAX_TOTAL_TEMPLATE_TARGET_SETS = 20_000`
  - `DUPLICATE_TEMPLATE_EXERCISES` (duplicate catalog `exerciseId`s within one template are rejected)
- **Backup validation & `formatVersion: 3` (`src/storage/backup.ts:21-35, 194-260`, `src/storage/backupImportValidation.ts`):**
  - Exports `formatVersion: 3`; `normalizeBackup` accepts `formatVersion` `1`, `2`, or `3` (`v1` makes `templateFolders` optional; `v1` and `v2` stamp `completedAt = createdAt` on any set missing `completedAt`).
  - `MAX_BACKUP_BYTES = 20 * 1024 * 1024` (20 MiB UTF-8 byte cap; `SettingsPanel` also checks `file.size` before reading)
  - `MAX_BACKUP_DEPTH = 8` (checked structurally before `JSON.parse`)
  - `BACKUP_RECORD_LIMITS`: `exercises: 5_000`, `workouts: 20_000`, `workoutExercises: 200_000`, `sets: 1_000_000`, `templates: 1_000`, `templateFolders: 1_000`, `templateExercises: MAX_TEMPLATE_EXERCISES` (`50`), `targetSets: 1_000` (on `workoutExercises`; templates enforce `50` per exercise and `20_000` total), `starterExerciseIds: 5_000`.
  - **Post-merge & relational validation (`backupImportValidation.ts`, `repository.ts:327-372`):** `merge` imports enforce `validateMergedRecordCounts` and `validateImportedTemplates` (`20_000` total target sets) against the combined dataset and reject changing an existing `workoutExercise.workoutId` or `set.workoutExerciseId`. `validateImportedWorkoutRows` allows at most one active workout (`completedAt === undefined`), rejects any set with `completedAt === undefined` inside a completed workout, enforces `50`/`500` set caps on the active workout, and rejects active-workout `startedAt` or set `completedAt` timestamps more than `24` hours after `importedAt` (`validateWorkout` also rejects `completedAt < startedAt`).
  - `BACKUP_TEXT_LIMITS`: `id: 100`, `name: 200` (legacy template names up to `200` characters validate and truncate to `80` characters on `importBackup`), `notes: 5_000`, `timestamp: 100`
  - Forbidden keys/IDs: `'__proto__'`, `'constructor'`, `'prototype'`, and `Object.prototype` keys.
- **Database v5 & stale-tab protection (`src/storage/database.ts:5-145`, `src/storage/setRepository.ts:62-160`):**
  - `DATABASE_VERSION = 5` backfills `completedAt = createdAt` on upgrade, closes older connections on `blocking`, and rejects with `DatabaseBlockedError` (reporting to `StorageBlockedBanner`) if blocked past `3_000` ms.
  - `SetRepository` checks parent workout state inside each `readwrite` transaction (`requireActiveWorkout`, `requireSet`), rejecting planned-set additions, unchecks, or set moves if another tab already completed or deleted the workout.

## 9. Pitfalls

- **`pinClock` stalls IndexedDB reads in `ActiveTimerBanner` and `SettingsPanel` (`e2e/helpers.ts:137-152`):** `pinClock` calls `page.clock.pauseAt(...)`, which stalls the async IndexedDB reads that drive the minimized workout bar and Settings preference loading—so the bar never attaches and Settings toggles stay `disabled`. Use `setClockStart(page, time)` (`page.clock.install({ time })` without pausing) whenever a spec interacts with the minimized bar or Settings; reserve `pinClock` for exact elapsed-time assertions on the workout screen alone.
- **Seeded set rows land asynchronously (`e2e/helpers.ts:105-115`, `e2e/uatHelpers.ts:242-246`):** Adding an exercise from the picker or starting a template writes planned `SetEntry` rows asynchronously (`seedPlannedSets: true`), and `useWorkoutSets` loads them after the card mounts. Counting `completeToggles` immediately reads `0` rows; always wait for the first seeded row (`await expect(completeToggles(page, name).first()).toBeVisible()` in Playwright, or `await screen.findByRole('button', { name: 'Set 1 options for ...' })` in Vitest) before counting rows or clicking `+ Add Set`.
- **`isMobile`-based skip in Playwright (`e2e/uat-15-compact-sets.e2e.ts:201`):** For mobile-only `test.describe` blocks, call `test.skip(({ isMobile }) => !isMobile, '...')` at the top of the `describe` block rather than placing `test.skip` inside an otherwise empty `beforeEach` (ESLint rejects empty/unused hook patterns, and per-test skips belong either in `test.skip(({ isMobile }) => ...)` or inside individual `test(..., async ({ page }, testInfo) => { test.skip(testInfo.project.name !== 'iphone', ...) })` bodies).
- **`tsc -b` includes `e2e/` (`tsconfig.json:25`, `package.json:8`):** `tsconfig.json` typechecks `["src", "vite.config.ts", "e2e", "playwright.config.ts"]` with `noUnusedLocals`, `noUnusedParameters`, and no `@types/node`. Any unused variable or untyped Node global in `e2e/*.ts` breaks `npx tsc -b` and `npm run build`.
- **Template drags must avoid the `80px` auto-scroll edge (`src/templateDrag.ts:14`, `e2e/uat-17-template-drag.e2e.ts:23-33`):** While a template card is lifted (`>= 350ms` hold), `useTemplateDrag` auto-scrolls the page whenever the pointer is within `AUTOSCROLL_EDGE_PX = 80` px of the top or bottom viewport edge, and the fixed bottom nav covers the bottom band. Always `scrollIntoView({ block: 'center' })` before measuring drag start/drop coordinates so the target does not scroll out from under the pointer.
- **Swipe gestures must start on `.swipe-row`, not inner buttons (`e2e/uat-15-compact-sets.e2e.ts:154-160`):** Starting a horizontal drag on the compact `✓` button or set-number menu button does not trigger row swipe-to-delete cleanly; target the row's `.swipe-row` (or `restRow(...)` button) when dispatching swipe gestures.
- **Initial load disabled states:** On Home, `"Start an empty workout"` is `disabled` until `HomeDashboard` finishes loading. On the active workout screen, `WorkoutHeader`'s `"Finish workout"` button is enabled during active sessions (disabled only while `finishing` is in flight), and in `SettingsPanel` preference controls stay `disabled={!loaded}` until `getPreferences()` resolves (except `RestAlertSettings`, which reads `localStorage` synchronously while disabling `"Rest timer notifications"` when `notificationAvailability() !== 'ready'`).
- **`lb` rounding & lossless edits (`src/domain/loadInput.ts:7-19`):** Loads are stored in `kg`. `formatLoadInput` rounds `lb` inputs to 2 decimal places, while `parseLoadInput(raw, initialRaw, originalKg, unit)` keeps `originalKg` untouched when `raw.trim() === initialRaw` so editing only reps in a prefilled row never causes kg/lb drift.
- **`deleteSetAndRenumber` (`src/storage/setRepository.ts:104-127`):** Both `useWorkoutSets` and `WorkoutHistory` call `repository.deleteSetAndRenumber(id)` (not `deleteSet`), which deletes the set and renumbers sibling `order` values to `0..n-1` in one `readwrite` transaction. Spy on `deleteSetAndRenumber` when testing set-deletion failures.
- **CRLF line endings:** Repository files use Windows CRLF (`\r\n`, `core.autocrlf=true`), and `buildWorkoutCsv` joins rows with `\r\n` (`src/storage/backup.ts:401`). Split CSV output on `\r\n` (or `/\r?\n/`) in assertions.
- **Large files:** `src/storage/repository.test.ts` (~43 KB), `src/storage/repository.ts` (~27 KB), `src/WorkoutHistory.tsx` (~24 KB), `src/style.css` (~23 KB), `src/storage/setRepository.test.ts` (~21 KB), and `src/TemplateEditor.test.tsx` (~21 KB) exceed 20 KB. Always `grep` with line numbers first and read narrow line ranges.
