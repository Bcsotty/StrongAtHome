# Testing Guide

Read this guide before writing or updating tests in **Strong at Home** (React 19 + TypeScript + Vite PWA). Prefer targeted `grep` + line-range reads over opening whole files—several sources exceed 20 KB.

## 1. Commands

Vitest (`v5`) runs unit and component tests in a `jsdom` environment with `@testing-library/jest-dom/vitest` registered in `src/test-setup.ts` (`vite.config.ts:51-54`). Playwright (`@playwright/test`) runs end-to-end specs in `e2e/*.e2e.ts` (`playwright.config.ts:9-35`).

```powershell
# Full unit + component suite (vitest run)
npm test

# Single unit/component test file
npm test -- src/WorkoutLogger.test.tsx

# Single Vitest test by name substring / regex
npm test -- -t "announces a skipped rest"

# Full Playwright end-to-end suite (builds dist/ + serves vite preview on port 4175)
npm run test:e2e

# Single Playwright spec or project (iphone | desktop)
npx playwright test e2e/workout-flow.e2e.ts --project=iphone

# Lint, typecheck, and production PWA build
npm run lint
npx tsc -b
npm run build
```

**How `npm run test:e2e` runs (`playwright.config.ts:7-35`):**
- `webServer` builds the production PWA and serves it with `npm run build && npx vite preview --port 4175 --strictPort` at `http://localhost:4175/` (`reuseExistingServer: !process.env.CI`, `timeout: 120_000`).
- Runs `e2e/**/*.e2e.ts` with `fullyParallel: true` across two projects: `iphone` (`devices['iPhone 13']` on Chromium) and `desktop` (`devices['Desktop Chrome']`).
- Locally (`process.env.CI` unset), `channel` is `'msedge'`, so Playwright uses the system Microsoft Edge without a separate browser download. In CI (`.github/workflows/ci.yml:19-26`), `channel` is `undefined` (`retries: 1`, `github` + `html` reporters) and the workflow runs `npx playwright install --with-deps chromium` before `npm run test:e2e`, uploading `playwright-report/` as an artifact.

Verified output (`b00a8be`):

```text
> strongathome@0.0.0 test
> vitest run

 RUN  v5.0.5
 Test Files  16 passed (16)
      Tests  230 passed (230)

> strongathome@0.0.0 test:e2e
> playwright test

Running 16 tests using 16 workers
  1 skipped
  15 passed (15.2s)
```

## 2. Layout and Naming

Unit and component tests live alongside their sources as `src/**/*.test.ts` and `src/**/*.test.tsx` (shared setup in `src/test-setup.ts`). End-to-end specs live in `e2e/*.e2e.ts` with shared drivers in `e2e/helpers.ts`.

> **Playwright spec naming:** Always name end-to-end files `e2e/*.e2e.ts` (never `*.test.ts` or `*.spec.ts`; UAT specs use `e2e/uat-*.e2e.ts` per [`docs/UAT.md`](UAT.md)). `playwright.config.ts` matches `**/*.e2e.ts` under `e2e/`, while `vite.config.ts` uses Vitest's default `include` glob (`**/*.{test,spec}.*`), keeping `npm test` from collecting Playwright files.

| Test file | Coverage |
| --- | --- |
| `src/App.test.tsx` | App shell, bottom nav, Home stats & recent sessions, theme toggle/persistence/`theme-color` meta, cross-screen timer banner |
| `src/WorkoutLogger.test.tsx` | Session start/resume, templates, set entry/edit/delete, stopwatch & rest overrides, `lb` load rounding, dialogs, error status |
| `src/WorkoutHistory.test.tsx` | Completed workout list, detail view, workout/set editing, atomic set deletion & renumbering, workout deletion, exercise history |
| `src/ExerciseCatalog.test.tsx` | Exercise CRUD/validation, search, body-part & equipment filters, archive/restore, starter movement seeding, load unit |
| `src/SettingsPanel.test.tsx` | Load unit, default rest, theme radios, JSON/CSV export & stale-backup reminder, import preview/merge/replace, storage persistence |
| `src/ActiveTimerBanner.test.tsx` | Sticky stopwatch & rest countdown banner, `Skip` / `+15s` actions, state-change-only `role="status"` announcements |
| `src/ConfirmDialog.test.tsx` | `useConfirm` confirm & prompt modals, initial focus, `Tab`/`Shift+Tab` trap, `Escape` dismissal, focus restoration |
| `src/download.test.ts` | `downloadTextFile` Web Share API (`canShare`/`share`), `AbortError` cancellation, anchor download + `revokeObjectURL` fallback |
| `src/storage/database.test.ts` | IndexedDB schema migrations (`DATABASE_VERSION = 3`), `templates` store upgrade, legacy `Dumbell` equipment normalization |
| `src/storage/repository.test.ts` | `WorkoutRepository` CRUD, snapshots, cascading deletes, `deleteSetAndRenumber`, templates, personal bests, JSON merge/replace rollback |
| `src/storage/backup.test.ts` | Backup byte/depth/record/text limits, forbidden keys, conflict counts, CSV row ordering and formula-injection escaping |
| `src/domain/validation.test.ts` | Set, equipment, and signed load validation (`MAX_*` bounds) plus `kg`/`lb` conversion |
| `src/domain/loadInput.test.ts` | `formatLoadInput` (2-decimal `lb` display) and `parseLoadInput` (lossless `kg` preservation when input text is unchanged) |
| `src/domain/stats.test.ts` | `calculateHomeStats` 7-day count, local-calendar day streak, and empty history |
| `src/domain/starterExercises.test.ts` | Starter catalog coverage across `Dumbell`, `Barbell`, `Bodyweight` and all measurement modes |
| `src/domain/ids.test.ts` | `createId()` with native `crypto.randomUUID` and fallback UUID generation on insecure HTTP origins |

### Playwright E2E Suite and `e2e/helpers.ts` Pattern

| E2E file | Coverage |
| --- | --- |
| `e2e/helpers.ts` | Shared navigation, workout-start, exercise-add, set-logging, finish, fresh-context, and download helpers |
| `e2e/workout-flow.e2e.ts` | Start workout, log weighted/assisted reps & timed sets, mid-workout reload resume, Home stats & History isolation |
| `e2e/backup-roundtrip.e2e.ts` | JSON & CSV download (`UTF-8` BOM + ASCII `-` loads) and full `Replace all` restore into a fresh browser context |
| `e2e/offline.e2e.ts` | Service worker registration/control, offline reload of app shell, and offline mid-workout persistence |
| `e2e/settings-theme.e2e.ts` | Dark/light radio toggle, `html[data-theme]`, dual `meta[name="theme-color"]` sync, and reload persistence |
| `e2e/accessibility-smoke.e2e.ts` | ≥ 44×44 CSS px bottom-nav touch targets (`iphone` project) and `ConfirmDialog` initial focus, `Tab`/`Shift+Tab` trap, `Escape` cancel, and focus return |

**Helper pattern (`e2e/helpers.ts:1-109`):**
- **Keep start-workout and add-exercise flows behind helpers:** Every interaction with starting a session (`startEmptyWorkout`) and adding exercises (`addExercise`) lives in `e2e/helpers.ts` rather than inline in spec files (`lines 3-6, 26-39`). When UI flows change (such as the Phase 7 Home dashboard, auto-naming, and modal exercise picker), update `e2e/helpers.ts` in one place so feature-unrelated specs stay stable; only specs directly testing a specific UI surface should assert on its internal controls.
- **Reusable step & locator helpers (`lines 10-91`):** Prefer `benchPress` / `plank` starter constants, `navButton` / `openNav` / `goHome`, `setEntryGroup` / `loggedSets`, `logRepsSet` / `logTimedSet` (which wait for `expectedCount`), `finishWorkout` (scopes the confirm button inside `page.getByRole('dialog')`), `completeBenchWorkout`, and `openFirstHistoryWorkout`.
- **Fresh-device & download helpers (`lines 94-109`):**
  - Use `browser.newContext(contextOptionsFor(testInfo))` when simulating a second empty device so viewport, user agent, touch, and `baseURL` match the active project (`iphone` or `desktop`).
  - Stub `navigator.canShare` to `() => false` with `page.addInitScript(...)` before triggering exports on mobile projects so `downloadTextFile` uses the `<a download>` path instead of the native share sheet (`e2e/backup-roundtrip.e2e.ts:12-14`), and read CSV text with `readDownloadText(download)` (`ignoreBOM: true` preserves `0xfeff`).

## 3. IndexedDB Isolation

`openWorkoutDatabase(name)` caches open `idb` connections by name in an in-memory `Map` (`src/storage/database.ts:4, 39-83`). Every IndexedDB test file must polyfill IndexedDB and isolate connections:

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

All five stateful feature views accept an optional `repository?: WorkoutRepository` prop (defaulting to `workoutRepository`) so tests can inject an isolated `WorkoutRepository`:

- **`WorkoutLogger`** (`src/WorkoutLogger.tsx:40-43`):
  `{ repository?: WorkoutRepository; onExit: () => void }`
- **`WorkoutHistory`** (`src/WorkoutHistory.tsx:100-104`):
  `{ repository?: WorkoutRepository; initialWorkoutId?: string; onStartWorkout?: () => void }`
- **`SettingsPanel`** (`src/SettingsPanel.tsx:10-15, 72`):
  `SettingsPanelProps = { repository?: WorkoutRepository; theme: ThemePreference; onThemeChange: (theme: ThemePreference) => void; onDataChanged?: () => void }`
- **`ExerciseCatalog`** (`src/ExerciseCatalog.tsx:36`):
  `{ repository?: WorkoutRepository }`
- **`ActiveTimerBanner`** (`src/ActiveTimerBanner.tsx:42-45`):
  `{ repository?: WorkoutRepository; onOpenWorkout: () => void }`

**`App` wiring (`src/App.tsx:26-175`):** `<App />` takes no props, reads/writes the initial theme in `localStorage` (`'strong-at-home-theme'`) and IndexedDB preferences, updates `document.documentElement.dataset.theme` and `meta[name="theme-color"]`, switches between `'Home'`, `'History'`, `'Exercises'`, `'Settings'`, and `'Workout'`, and renders `<ActiveTimerBanner onOpenWorkout={() => setActivePage('Workout')} />` persistently outside the page switch.

## 5. Locator Conventions and Key Accessible Names

### WorkoutLogger (`src/WorkoutLogger.tsx`)
- **New-set fieldset (`lines 634-642`):** `<fieldset>` with visually hidden `<legend>` `"<Exercise> — new set"` (uses U+2014 em dash `—`). Scope inputs with `within`:
  ```ts
  const group = screen.getByRole('group', { name: /^Bench press — new set$/i })
  const reps = within(group).getByLabelText(/^Reps/i)
  ```
  Visible input labels inside the new-set group: `Reps`, `Duration (sec)`, `Load (kg)` / `Load (lb)`, `Rest after (sec)`, `Notes`.
- **Edit-set fieldset (`lines 610-618`):** `<fieldset>` with `<legend>` `"Edit set N of <Exercise>"` (opened via row button `aria-label="Edit set N"`, alongside `aria-label="Delete set N"` at `line 627`). Inside the edit fieldset, timed duration is labeled `Seconds` (not `Duration (sec)`), alongside `Reps`, `Load (kg)` / `Load (lb)`, `Rest after (sec)`, and buttons `"Save"` / `"Cancel"`.
- **Session & exercise controls:**
  - Pre-start: `"Workout name"` input, optional combobox `"Choose workout template"` (`line 510`), submit button `"Start workout"` or `"Start from template"` (`line 519`), list `"Saved templates"` (`line 521`) with `"Delete template <Name>"` (`line 524`).
  - Active workout: `"Default rest seconds"` (`line 560`), `"Save details"` (`line 564`), `"Save workout as template"` (`line 567`), combobox `"Choose an exercise"` (`line 572`), button `"Add exercise section"` (`line 576`, becomes `"All exercises added"` when exhausted), `"Add set N"` (`line 641`), `"Start stopwatch"` / `"Stop & use time"` (`line 637`), `"Use last set values"` (`line 633`), `"Finish workout"` (`line 651`).
  - Reorder group (`lines 597-600`): `role="group"` named `"Reorder <Exercise>"` with `"Move <Exercise> up"`, `"Move <Exercise> down"`, and `"Remove <Exercise>"`. Logged sets sit in `<ol aria-label="Sets for <Exercise>">` (`line 606`).

### Navigation (`src/App.tsx:19-24, 96-115, 167-174`)
- `<nav aria-label="Main navigation">` contains four buttons: `"Home"`, `"History"`, `"Exercises"`, `"Settings"` (`aria-current="page"` marks the active screen).
- Workout is not a bottom-nav tab; open it via `"Start or resume workout"` on Home (`App.tsx:111`), `"Start a workout"` in empty History (`WorkoutHistory.tsx:157`), or `"Workout"` in `ActiveTimerBanner` (`ActiveTimerBanner.tsx:167`).
- Header theme toggle: `"Switch to dark theme"` / `"Switch to light theme"` with `aria-pressed`.

### Settings (`src/SettingsPanel.tsx:273-388`)
- Preferences: `"Load unit"`, `"Default rest between sets (seconds)"`, `"Save rest time"`, fieldset `"Theme"` (`"Light"` / `"Dark"` radios).
- Backup & restore: `"Download backup (JSON)"`, `"Download workout history (CSV)"`, file input `"Choose backup file"`. Selecting a valid backup reveals `"Import preview"` with `"Merge into this device"`, `"Replace all"`, and `"Cancel import"`.
- Data protection: `"Keep data on this device"` (rendered when `navigator.storage.persist` is available and not yet granted).

### History (`src/WorkoutHistory.tsx`)
- **List (`lines 145-180`):** `h1` `"History"`, `listitem` cards with workout title (defaults to `"Workout"`), duration, `"N exercise(s) · M set(s)"`, and exercise names.
- **Detail (`lines 284-415`):** back button (`"← Back to history"` or `"← Back to exercise history"`), `"Edit workout details"` (`"Workout name"`, `"Workout notes"`, `"Save details"`, `"Cancel"`), `"Delete workout"`, exercise heading buttons (`<Exercise>`) that open Exercise History (`"← Back to workout"`), and set row buttons `aria-label="Edit set N of <Exercise>"` / `aria-label="Delete set N of <Exercise>"`.
- **History set editor (`lines 195-242`):** Renders a `<form>` (not a `<fieldset>`), with labels `Reps`, `Duration (seconds)`, `Load adjustment (kg)` / `Load adjustment (lb)`, `Rest after (seconds)`, `Notes`, and buttons `"Save set"` / `"Cancel"`.

### Signed Loads: UI vs CSV
- **UI (`formatLoad` in `src/domain/units.ts:14-22`):** Positive values prefix `+` (`+20 kg`), zero has no sign (`0 kg`), `undefined` renders `'—'`, and negative (assistance) values use Unicode minus **U+2212** (`−10 kg`, `\u2212`), **not** ASCII `-`.
- **CSV (`buildWorkoutCsv` in `src/storage/backup.ts:326-348`):** Numeric load cells use standard JS number formatting with ASCII `-` (e.g. `-10`). Formula-injection quoting (`'` prefix) applies only to string cells, not numeric load values.

### Status vs Alert Roles
- **`WorkoutLogger`** (`lines 534, 650`): Renders **all** feedback—both confirmations (`"Set saved."`, `"Exercise added."`) and validation/repository errors—in `<p className="workout-message" role="status">`. It never renders `role="alert"`.
- **`SettingsPanel`** (`lines 269, 295, 297, 325-326, 340-341, 385-386`): Uses `role="alert"` for errors and `role="status"` for save/export/import/persistence confirmations.
- **`WorkoutHistory`** (`lines 151-152, 235, 286, 292, 345, 357, 438-439`): Uses `role="status"` for `"Loading…"` states and `role="alert"` for load, action, and form errors.
- **`ExerciseCatalog`** (`lines 193, 280`): Uses `role="alert"` for load and form validation errors.
- **`ActiveTimerBanner`** (`line 147`): Always mounts `<div className="sr-only" role="status">` for screen-reader timer announcements.

## 6. In-App Dialogs (`useConfirm`)

`useConfirm()` in `src/ConfirmDialog.tsx` (`lines 128-193`) replaces `window.confirm` and `window.prompt`—stubbing browser globals will have no effect.

- Renders `<div role="dialog" aria-modal="true" aria-labelledby={titleId}>` where `<h2>` provides the dialog's accessible name.
- Initial focus lands on `"Cancel"` (confirm) or the `<input type="text">` (prompt). `Escape` or backdrop `mouseDown` cancels; closing restores focus to the trigger.
- Helper pattern used in `src/WorkoutLogger.test.tsx:604-605` (see also `WorkoutHistory.test.tsx:220-253`, `SettingsPanel.test.tsx:309`):
  ```ts
  const confirmDialog = async (name: RegExp, button: string) =>
    fireEvent.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: button }))

  // Confirm or cancel:
  await confirmDialog(/remove this set/i, 'Remove set')
  await confirmDialog(/finish this workout/i, 'Cancel')
  ```
- For prompt dialogs (e.g. `"Save as template"` in `WorkoutLogger.tsx:387`), query `await screen.findByRole('dialog', { name: /save as template/i })`, change `getByLabelText('Template name')`, and click `"Save template"`.

## 7. Timers

- **`localStorage` keys (`src/domain/timers.ts:1-5`):**
  - `stopwatchStorageKey(workoutExerciseId)` → `` `strong-at-home-stopwatch:${workoutExerciseId}` `` (epoch ms `startedAt`).
  - `restTimerStorageKey(setId)` → `` `strong-at-home-rest-timer:${setId}` `` (adjusted epoch ms deadline; initial deadline derives from `Date.parse(lastSet.createdAt) + restSeconds * 1000`).
- **`ActiveTimerBanner` (`src/ActiveTimerBanner.tsx:42-170`):**
  - Refreshes from IndexedDB + `localStorage` on mount and every `1000ms`; updates its visible clock every `250ms` while active.
  - The visible `<aside aria-label="Active workout timers">` has no `aria-live`. Only state transitions update `<div className="sr-only" role="status">`: `"Stopwatch started for <Exercise>"`, `"Stopwatch stopped for <Exercise>"`, `"Rest started for <Exercise>, <duration>"`, `"Rest extended by 15 seconds, <duration> remaining"`, `"Rest skipped"`, and `"Rest finished for <Exercise>"`. Timers already running on initial mount are silent, and skipping suppresses `"Rest finished"`.
- **Real timers + `Date.now` spies (avoid `vi.useFakeTimers` with IndexedDB):**
  - `fake-indexeddb` schedules async work via timers; enabling `vi.useFakeTimers()` in IndexedDB tests stalls promises.
  - For stopwatch elapsed-time assertions in `WorkoutLogger`, keep real timers and mock `Date.now` (`src/WorkoutLogger.test.tsx:225-235`):
    ```ts
    let fakeNow = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow)
    fireEvent.click(screen.getByRole('button', { name: /start stopwatch/i }))
    fakeNow += 3_400
    fireEvent.click(screen.getByRole('button', { name: /stop & use time/i }))
    ```
  - For `ActiveTimerBanner` polling/expiry tests, keep real timers, seed short deadlines (e.g. `Date.now() + 1_200`), and assert with `waitFor(..., { timeout: 4000 })` (`src/ActiveTimerBanner.test.tsx:63-112`). Reserve `vi.useFakeTimers()` for pure DOM utilities without IndexedDB (`src/download.test.ts:51`).

## 8. Domain and Backup Limits

Test boundary conditions against exported constants rather than hardcoded magic numbers:

- **Domain validation (`src/domain/validation.ts:21-26`):**
  - `MAX_REPS = 10_000` (whole integer `1..10_000`)
  - `MAX_DURATION_SECONDS = 86_400` (whole integer `1..86_400`)
  - `MAX_REST_SECONDS = 86_400` (whole integer `0..86_400` for per-set rest, exercise rest, and legacy backup import)
  - `MAX_DEFAULT_REST_SECONDS = 3_600` (whole integer `0..3_600` in UI and `saveDefaultRestSeconds`; imported legacy preferences above `3_600` clamp to `3_600`)
  - `MAX_ORDER = 100_000` (whole integer `0..100_000`)
  - `MAX_LOAD_ADJUSTMENT_KG = 2_000` (finite number in `[-2_000, 2_000]` kg)
- **Backup validation (`src/storage/backup.ts:18-34`):**
  - `MAX_BACKUP_BYTES = 20 * 1024 * 1024` (20 MiB UTF-8 byte cap; `SettingsPanel` also checks `file.size` before reading)
  - `MAX_BACKUP_DEPTH = 8` (checked structurally before `JSON.parse`)
  - `BACKUP_RECORD_LIMITS`: `exercises: 5_000`, `workouts: 20_000`, `workoutExercises: 200_000`, `sets: 1_000_000`, `templates: 1_000`, `templateExercises: 1_000`, `targetSets: 1_000`, `starterExerciseIds: 5_000`
  - `BACKUP_TEXT_LIMITS`: `id: 100`, `name: 200`, `notes: 5_000`, `timestamp: 100`
  - Forbidden keys/IDs: `'__proto__'`, `'constructor'`, `'prototype'`, and `Object.prototype` keys (`backup.ts:34, 96-98`).

## 9. Pitfalls

- **Async enrichment after adding an exercise (`src/WorkoutLogger.tsx:227-253`):** `addExercise()` clears `busy` as soon as the section is saved, then runs `void loadExerciseHistory(entry)` in the background to populate `"Use last set values"` and `"Logged bests:"`. Await `findByRole('button', { name: /use last set values/i })` before clicking prefill, and note that sets saved before enrichment resolves merge via `Math.max` (`WorkoutLogger.test.tsx:149-173`).
- **`busy` and `!loaded` disabled states:** `"Start workout"` starts disabled until initial catalog loading completes (`await waitFor(() => expect(button).toBeEnabled())`, `WorkoutLogger.test.tsx:51-53`). `"Add exercise section"` and `"Add set N"` disable while `busy` is `true`—wait for `"Add set N+1"` before logging the next set. In `SettingsPanel`, preference controls stay `disabled={!loaded}` until `getPreferences()` resolves (`SettingsPanel.test.tsx:51`).
- **`lb` rounding & lossless edits (`src/domain/loadInput.ts:7-19`):** Loads are stored in `kg`. `formatLoadInput` rounds `lb` inputs to 2 decimal places, while `parseLoadInput(raw, initialRaw, originalKg, unit)` keeps `originalKg` untouched when `raw.trim() === initialRaw` so editing only reps or notes never causes kg/lb drift (`WorkoutLogger.test.tsx:540-563`).
- **`deleteSetAndRenumber` (`src/storage/repository.ts:614-638`):** Both `WorkoutLogger` and `WorkoutHistory` call `repository.deleteSetAndRenumber(id)` (not `deleteSet`), which deletes the set and renumbers sibling `order` values to `0..n-1` in one readwrite transaction. Spy on `deleteSetAndRenumber` when testing set-deletion failures (`WorkoutLogger.test.tsx:625`, `WorkoutHistory.test.tsx:233`).
- **CRLF line endings:** Repository files use Windows CRLF (`\r\n`, `core.autocrlf=true`), and `buildWorkoutCsv` joins rows with `\r\n` (`src/storage/backup.ts:347`). Split CSV output on `\r\n` (or `/\r?\n/`) in assertions.
- **Large files:** `src/WorkoutLogger.tsx` (~38 KB), `src/WorkoutLogger.test.tsx` (~34 KB), `src/style.css` (~33 KB), `src/storage/repository.test.ts` (~30 KB), `src/storage/repository.ts` (~29 KB), and `src/WorkoutHistory.tsx` (~24 KB) exceed 20 KB. Always `grep` with line numbers first and read narrow line ranges.
