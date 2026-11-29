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
- **Port `4175` warning (`reuseExistingServer`):** Locally (`process.env.CI` unset), `reuseExistingServer` is `true`, so Playwright will silently run against whatever server is already listening on port `4175` (such as a stale `vite preview` from an older branch or build) instead of rebuilding `dist/`. Always check that port `4175` is free before running `npm run test:e2e` (for example, `Get-NetTCPConnection -LocalPort 4175 -ErrorAction SilentlyContinue`).
- Runs `e2e/**/*.e2e.ts` with `fullyParallel: true` across two projects: `iphone` (`devices['iPhone 13']` on Chromium) and `desktop` (`devices['Desktop Chrome']`).
- Locally (`process.env.CI` unset), `channel` is `'msedge'`, so Playwright uses the system Microsoft Edge without a separate browser download. In CI (`.github/workflows/ci.yml:24-25`), `channel` is `undefined` (`retries: 1`, `github` + `html` reporters) and the workflow runs `npx playwright install --with-deps chromium` before `npm run test:e2e`, uploading `playwright-report/` as an artifact.

Verified output (`d249a8b`):

```text
> strongathome@0.0.0 test
> vitest run

 RUN  v5.0.5
 Test Files  29 passed (29)
      Tests  420 passed (420)

> strongathome@0.0.0 test:e2e
> playwright test

Running 122 tests using 16 workers
  17 skipped
  105 passed (46.6s)
```

All **17 skipped** runs are iPhone-only checks that skip themselves on the `desktop` project via `test.skip(testInfo.project.name !== 'iphone', …)`—all 17 run and pass on the `iphone` project:
- `e2e/accessibility-smoke.e2e.ts`: bottom-nav 44×44 CSS px target test (`1`)
- `e2e/uat-2-dashboard.e2e.ts`: two-column template card grid test (`1`)
- `e2e/uat-5-exercise-picker.e2e.ts`: no-overflow and ≥ 44px picker controls test (`1`)
- `e2e/uat-visual.e2e.ts`: 5 UAT screens plus 2 negative controls in light and dark themes (`14`)

## 2. Layout and Naming

Unit and component tests live alongside their sources as `src/**/*.test.ts` and `src/**/*.test.tsx` (shared setup in `src/test-setup.ts`). End-to-end specs live in `e2e/*.e2e.ts` with shared drivers in `e2e/helpers.ts` and `e2e/uatHelpers.ts`.

> **Playwright spec naming:** Always name end-to-end files `e2e/*.e2e.ts` (never `*.test.ts` or `*.spec.ts`; UAT specs use `e2e/uat-*.e2e.ts` per [`docs/UAT.md`](UAT.md)). `playwright.config.ts` matches `**/*.e2e.ts` under `e2e/`, while `vite.config.ts` uses Vitest's default `include` glob (`**/*.{test,spec}.*`), keeping `npm test` from collecting Playwright files.

| Test file | Coverage |
| --- | --- |
| `src/App.test.tsx` | App shell, bottom nav, Home dashboard/template-editor routing, stats & recent sessions, theme toggle/persistence/`theme-color` meta, cross-screen timer banner |
| `src/HomeDashboard.test.tsx` | Quick start/resume, folder CRUD & collapse, template cards, `…` action menus, move sheet, preview dialog, per-template last performed |
| `src/TemplateEditor.test.tsx` | Standalone template create/edit, folder select, picker integration, target sets across modes, reorder/remove, validation & target-set caps |
| `src/ExercisePicker.test.tsx` | Searchable modal picker, body-part & equipment filters, A–Z/Z–A sort, jump index, multi-select, disabled `"Added"` rows, inline creation |
| `src/ExerciseForm.test.tsx` | Shared exercise create/edit form, measurement mode radios, validation errors, archive/restore callback |
| `src/WorkoutLogger.test.tsx` | Active session logging, picker exercise adds & partial-add messages, set entry/edit/delete, stopwatch & rest overrides, `lb` rounding, save as template, dialogs |
| `src/WorkoutHistory.test.tsx` | Completed workout list, detail view, workout/set editing, atomic set deletion & renumbering, workout deletion, exercise history |
| `src/ExerciseCatalog.test.tsx` | Exercise CRUD/validation, search, body-part & equipment filters, archive/restore, starter movement seeding, load unit |
| `src/SettingsPanel.test.tsx` | Load unit, default rest, theme radios, JSON/CSV export & stale-backup reminder, import preview/merge/replace, storage persistence |
| `src/ActiveTimerBanner.test.tsx` | Sticky stopwatch & rest countdown banner, `Skip` / `+15s` actions, state-change-only `role="status"` announcements |
| `src/ConfirmDialog.test.tsx` | `useConfirm` confirm & prompt modals, initial focus, `Tab`/`Shift+Tab` trap, `Escape` dismissal, focus restoration |
| `src/Sheet.test.tsx` | Modal bottom `Sheet` (`Close`, header action, footer, `Escape` & backdrop dismissal, focus restoration) |
| `src/MenuButton.test.tsx` | `…` `MenuButton` (`aria-haspopup="menu"`, `aria-expanded`, arrow-key navigation, `Escape` close, focus restoration) |
| `src/useFocusTrap.test.tsx` | Reusable `useFocusTrap` hook (`Tab`/`Shift+Tab` containment, `Escape` callback, opener focus restoration) |
| `src/measurement.test.ts` | `usesReps`, `usesTime`, `usesLoad`, and `measurementModeLabel` helpers |
| `src/relativeTime.test.ts` | `formatLastPerformed` relative date formatting (`"Never"`, `"Today"`, `"Yesterday"`, `"N days ago"`, calendar fallback) |
| `src/templateDraft.test.ts` | Template editor reducer (`templateDraft`), target-set truncation flag, and `TemplateInput` conversion |
| `src/templateFormat.test.ts` | Template card exercise summary formatting (`templateExerciseSummary`) |
| `src/download.test.ts` | `downloadTextFile` Web Share API (`canShare`/`share`), `AbortError` cancellation, anchor download + `revokeObjectURL` fallback |
| `src/storage/database.test.ts` | IndexedDB schema migrations (`DATABASE_VERSION = 4`), `templates` and `templateFolders` store upgrades, legacy `Dumbell` normalization |
| `src/storage/repository.test.ts` | `WorkoutRepository` CRUD, snapshots, cascading deletes, `deleteSetAndRenumber`, exercise ordering, personal bests, JSON merge/replace & legacy truncation |
| `src/storage/templateRepository.test.ts` | `TemplateRepository` CRUD, duplicate naming, folder unfiling & order-overflow reindexing, per-template `lastPerformedAt`, template/set budget limits |
| `src/storage/backup.test.ts` | Backup byte/depth/record/text/template limits, forbidden keys, conflict counts, CSV row ordering and formula-injection escaping |
| `src/domain/validation.test.ts` | Set, equipment, signed load, template, and folder validation (`MAX_*` bounds, duplicate catalog IDs) plus `kg`/`lb` conversion |
| `src/domain/workoutNames.test.ts` | `autoWorkoutName` local time-of-day windows and `displayWorkoutName` fallback for legacy unnamed workouts |
| `src/domain/loadInput.test.ts` | `formatLoadInput` (2-decimal `lb` display) and `parseLoadInput` (lossless `kg` preservation when input text is unchanged) |
| `src/domain/stats.test.ts` | `calculateHomeStats` 7-day count, local-calendar day streak, and empty history |
| `src/domain/starterExercises.test.ts` | Starter catalog coverage across `Dumbell`, `Barbell`, `Bodyweight` and all measurement modes |
| `src/domain/ids.test.ts` | `createId()` with native `crypto.randomUUID` and fallback UUID generation on insecure HTTP origins |

### Playwright E2E Suite, `e2e/helpers.ts`, and `e2e/uatHelpers.ts`

| E2E file | Coverage |
| --- | --- |
| `e2e/helpers.ts` | Shared navigation, `startEmptyWorkout` / `resumeWorkout`, picker `addExercise`, set-logging, finish, fresh-context, and download helpers |
| `e2e/uatHelpers.ts` | Standalone UAT helpers for Home dashboard, folders, `createTemplate`, card/folder `…` menus, `openPreview` / `startFromPreview`, and in-app prompt/confirm dialogs |
| `e2e/workout-flow.e2e.ts` | Start workout, log weighted/assisted reps & timed sets, mid-workout reload resume, Home stats & History isolation (`2` tests) |
| `e2e/backup-roundtrip.e2e.ts` | JSON & CSV download (`UTF-8` BOM + ASCII `-` loads) and full `Replace all` restore into a fresh browser context (`1` test) |
| `e2e/offline.e2e.ts` | Service worker registration/control, offline reload of app shell, and offline mid-workout persistence (`1` test) |
| `e2e/settings-theme.e2e.ts` | Dark/light radio toggle, `html[data-theme]`, dual `meta[name="theme-color"]` sync, and reload persistence (`2` tests) |
| `e2e/accessibility-smoke.e2e.ts` | ≥ 44×44 CSS px bottom-nav touch targets (`iphone` only) and `ConfirmDialog` initial focus, `Tab`/`Shift+Tab` trap, `Escape` cancel, and focus return (`2` tests) |
| `e2e/uat-1-create-template.e2e.ts` | `UAT-1`: standalone template creation (signed load, timed set, reorder, zero workouts created), empty-name `role="alert"`, edit, duplicate, move to folder, delete (`6` tests) |
| `e2e/uat-2-dashboard.e2e.ts` | `UAT-2`: quick start, folder create/rename/delete-unfile/collapse (`aria-expanded`), counts, 2-column grid (`iphone` only), no overflow, card `…` menu focus (`10` tests) |
| `e2e/uat-3-auto-naming.e2e.ts` | `UAT-3`: no up-front name prompt, pinned local-clock auto-names (`06:30` & `13:00`), editable workout name across reload, History/Home display, template name priority (`6` tests) |
| `e2e/uat-4-template-preview.e2e.ts` | `UAT-4`: preview dialog (`Close`, `Edit`, `Last performed`, `N × <exercise>` + body part), focus return, `Start workout`, per-template `Today` vs `Never`, active-workout `Resume current workout` (`8` tests) |
| `e2e/uat-5-exercise-picker.e2e.ts` | `UAT-5`: modal picker, search, Body part & Equipment filters, sort toggle (`aria-pressed`), letter groups & jump index, multi-select & `Added`, `Create “<query>”`, `Escape` focus return, `iphone` overflow/44px (`9` tests) |
| `e2e/uat-visual.e2e.ts` | `iphone`-only light & dark audit of 5 UAT surfaces (Home dashboard, Template preview, Template editor, Exercise picker, Card actions menu) + 2 negative controls per theme (`14` tests) |

**Helper & UAT patterns:**
- **Keep generic workout flows behind `e2e/helpers.ts` (`lines 1-116`):** Non-UAT specs start/resume workouts (`startEmptyWorkout`, `resumeWorkout`) and add exercises (`addExercise`) through `e2e/helpers.ts` rather than inlining dashboard or picker locators, plus `benchPress` / `plank`, `navButton` / `openNav` / `goHome`, `setEntryGroup` / `loggedSets`, `logRepsSet` / `logTimedSet`, `finishWorkout`, `completeBenchWorkout`, `openFirstHistoryWorkout`, `contextOptionsFor(testInfo)` (fresh-device emulation), and `readDownloadText(download)` (`ignoreBOM: true`, paired with `navigator.canShare = () => false` via `page.addInitScript` on mobile exports).
- **Template & dashboard UAT helpers (`e2e/uatHelpers.ts:1-194`):** UAT specs (`uat-1`, `uat-2`, `uat-4`) use `e2e/uatHelpers.ts` (`openHome`, `expectNoWorkoutCreated`, `createFolder`, `createTemplate`, `addExercisesFromPicker`, `fillExercise`, `chooseCardAction`, `chooseFolderAction`, `openPreview`, `startFromPreview`, `completeTemplateWorkout`, `fillInAppPrompt`, `confirmInAppDialog`). `e2e/uatHelpers.ts` intentionally avoids importing `e2e/helpers.ts` so changes to one helper file do not ripple into the other.
- **Deterministic local clock for auto-naming (`e2e/uat-3-auto-naming.e2e.ts:4-8, 25-39`):** Pin the browser time zone at the top of the spec with `test.use({ timezoneId: 'America/New_York' })`, then install a fixed timestamp before `page.goto('/')` with `await page.clock.install({ time: new Date('2026-11-29T06:30:00-05:00') })` so local-hour auto-naming (`autoWorkoutName`) is deterministic on any host machine or CI runner.
- **In-page visual & accessibility audit (`e2e/uat-visual.e2e.ts:29-140, 231-290`):** Runs on the `iphone` project across light and dark themes by passing `runAuditInPage` to `page.evaluate(...)`. It asserts:
  1. Zero horizontal overflow (`documentElement.scrollWidth - clientWidth === 0`).
  2. Non-vacuous element counts (`controls > 0` and `texts > 0`) and WCAG AA text contrast (`4.5:1` normal, `3:1` large text, parsing both `rgb()`/`rgba()` and Chromium `color(srgb …)` values).
  3. Touch targets ≥ `44×44` CSS px (or ≥ `44` px tall when ≥ `80%` viewport width) using **label-aware effective hit boxes**: for `<input>`/`<select>`/`<textarea>` wrapped in `<label>` or associated via `label[for]`, the audit takes the larger of the control and `<label>` boxes (WCAG 2.5.8, matching the picker's `24px` checkbox inside a full-width `56px` `<label>`). Two negative controls per theme inject a `20×20px` button + low-contrast text (must fail) and a `24px` checkbox inside a `56px` `<label>` (must pass) to prove the audit itself is active.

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
- **`WorkoutLogger`** (`src/WorkoutLogger.tsx:15-18`):
  `{ repository?: WorkoutRepository; onExit: () => void }` (sessions are started on Home via `HomeDashboard` or `repository.startOrResumeWorkout()` before mounting `WorkoutLogger`)
- **`WorkoutHistory`** (`src/WorkoutHistory.tsx:100-104`):
  `{ repository?: WorkoutRepository; initialWorkoutId?: string; onStartWorkout?: () => void }`
- **`SettingsPanel`** (`src/SettingsPanel.tsx:10-15, 72`):
  `SettingsPanelProps = { repository?: WorkoutRepository; theme: ThemePreference; onThemeChange: (theme: ThemePreference) => void; onDataChanged?: () => void }`
- **`ExerciseCatalog`** (`src/ExerciseCatalog.tsx:36`):
  `{ repository?: WorkoutRepository }`
- **`ActiveTimerBanner`** (`src/ActiveTimerBanner.tsx:42-45`):
  `{ repository?: WorkoutRepository; onOpenWorkout: () => void }`

**`App` wiring (`src/App.tsx:28-174`):** `<App />` takes no props, reads/writes the initial theme in `localStorage` (`'strong-at-home-theme'`) and IndexedDB preferences, updates `document.documentElement.dataset.theme` and `meta[name="theme-color"]`, switches between `'Home'` (`HomeDashboard`), `'Template'` (`TemplateEditor`), `'History'`, `'Exercises'`, `'Settings'`, and `'Workout'` (`WorkoutLogger`), and renders `<ActiveTimerBanner onOpenWorkout={() => setActivePage('Workout')} />` persistently outside the page switch.

## 5. Locator Conventions and Key Accessible Names

### Home Dashboard, Folders & Template Preview (`src/HomeDashboard.tsx`, `src/TemplateCard.tsx`, `src/TemplateFolderSection.tsx`, `src/TemplatePreview.tsx`, `src/MoveTemplateSheet.tsx`)
- **Quick start (`HomeDashboard.tsx:92-104`):** `"Start an empty workout"` when no session is active (`disabled` until initial dashboard data loads), or `"Resume workout"` (`aria-describedby` pointing to the active workout's display name) when an unfinished workout exists.
- **Templates header (`HomeDashboard.tsx:107-113`):** heading `"Templates"`, `"New folder"` (opens in-app prompt dialog `"New folder"` with input `"Folder name"` and button `"Create folder"`), and `"+ Template"` (opens `TemplateEditor`).
- **Folder sections (`TemplateFolderSection.tsx:17-33`, `HomeDashboard.tsx:119-138`):**
  - Collapsible toggle button named `"<Folder> (<count>)"` (or `"My templates (<count>)"` for unfiled templates) with `aria-expanded` (`true`/`false`).
  - Folder `"…"` `MenuButton`: button `aria-label="Actions for folder <Folder>"` (`aria-haspopup="menu"`, `aria-expanded`) opening `role="menu"` `"Actions for folder <Folder>"` with `menuitem`s `"Rename"` and `"Delete"` (`Escape` closes and returns focus to the trigger).
- **Template cards (`TemplateCard.tsx:18-40`):**
  - Full-card primary button named after the template (`<Template>`), `aria-describedby` the exercise summary and `"Last performed: <relative date | Never>"`.
  - Card `"…"` `MenuButton`: button `aria-label="Actions for <Template>"` opening `role="menu"` `"Actions for <Template>"` with `menuitem`s `"Edit"`, `"Duplicate"`, `"Move to folder"`, and `"Delete"`.
  - `"Move to folder"` opens `MoveTemplateSheet` (`role="dialog"` named `"Move <Template>"`, `"Close"`, list `"Folders"` with `"My templates"` and folder buttons, `aria-current="true"` on the current location).
- **Template preview dialog (`TemplatePreview.tsx:8-53`, `Sheet.tsx:10-32`):**
  - `role="dialog"` (`aria-modal="true"`) named `<Template>`, header `"Close"` and `"Edit"` buttons, `"Last performed: <relative date | Never>"`, list `"Exercises"` with `"N × <exercise name>"` and body part underneath, and footer primary button `"Start workout"` (replaced by `"Resume current workout"` plus explanatory copy when another workout is already in progress).

### Template Editor (`src/TemplateEditor.tsx`)
- **Form & header (`lines 84-117`):** `h1` `"New template"` (creating) or `"Edit template"` (editing), `"Template name"` input (`maxLength={80}`, `aria-invalid` on name error), `"Folder"` select (`"No folder"` plus folder options), `"Add exercises"` button (opens `ExercisePicker`), validation error list in `role="alert"`, and `"Cancel"` / `"Save template"` buttons.
- **Per-exercise group (`lines 12-60`):** `article` with `role="group"` named `<Exercise>`, reorder/remove buttons `"Move <Exercise> up"`, `"Move <Exercise> down"`, and `"Remove <Exercise>"`, per-set `<fieldset>` with visually hidden `<legend>` `"<Exercise> — set N"` (`Reps`, `Duration (sec)`, `Load (<unit>)`, and `"Remove set N of <Exercise>"` when >1 set), `"Add set to <Exercise>"` (`disabled` at `50` sets), and `"Rest after each set (sec)"`.

### Exercise Picker (`src/ExercisePicker.tsx`)
- **Dialog & header (`lines 166-196`):** `role="dialog"` (`aria-modal="true"`) named `"Add exercises"` (switches its `aria-labelledby` heading to `"New exercise"` while the inline `ExerciseForm` is open; `Escape` exits the inline form back to the picker list before dismissing the dialog), `"Close"`, `"New"`, and `"Add"` / `"Add (n)"` (`disabled` when `0` exercises are selected).
- **Search, filters & navigation (`lines 198-218`):** searchbox `"Search exercises"`, selects `"Body part"` (`"Any body part"` + categories) and `"Equipment"` (`"Any equipment"` + `Dumbell` / `Barbell` / `Bodyweight`), sort toggle button `"Sort Z to A"` / `"Sort A to Z"` (`aria-pressed={descending}`), and `<nav aria-label="Jump to letter">` with letter links (`A`–`Z`, `#`).
- **Results & inline creation (`lines 220-264`):** screen-reader result count (`role="status"`), letter-grouped checkboxes named `<Exercise>` (`aria-describedby` body part/equipment and `"Added"` when already present and `disabled`), and empty-search button `"Create “<query>”"` (pre-fills `ExerciseForm` and auto-selects the saved exercise).

### WorkoutLogger & WorkoutExerciseCard (`src/WorkoutLogger.tsx`, `src/WorkoutExerciseCard.tsx`)
- **New-set fieldset (`WorkoutExerciseCard.tsx:86-94`):** `<fieldset>` with visually hidden `<legend>` `"<Exercise> — new set"` (uses U+2014 em dash `—`). Scope inputs with `within`:
  ```ts
  const group = screen.getByRole('group', { name: /^Barbell bench press — new set$/i })
  const reps = within(group).getByLabelText(/^Reps/i)
  ```
  Visible input labels inside the new-set group: `Reps`, `Duration (sec)`, `Load (kg)` / `Load (lb)`, `Rest after (sec)`, `Notes`.
- **Edit-set fieldset (`WorkoutExerciseCard.tsx:64-73`):** `<fieldset>` with `<legend>` `"Edit set N of <Exercise>"` (opened via row button `aria-label="Edit set N"`, alongside `aria-label="Delete set N"` at `line 80`). Inside the edit fieldset, timed duration is labeled `Seconds` (not `Duration (sec)`), alongside `Reps`, `Load (kg)` / `Load (lb)`, `Rest after (sec)`, and buttons `"Save"` / `"Cancel"`.
- **Active session & exercise controls (`WorkoutLogger.tsx:461-536`, `WorkoutExerciseCard.tsx:52-94`):**
  - `"← Home"`, `"Workout name"` (pre-populated with the time-of-day auto-name or template name), `"Workout notes"`, `"Default rest seconds"`, `"Save details"`, `"Save workout as template"` (shown once ≥ 1 exercise is added), `"Add exercises"` (opens the `"Add exercises"` modal picker dialog; stays enabled while exercise additions are saving, and exercises still saving appear disabled as `"Added"` if the picker is reopened), `"Add set N"`, `"Start stopwatch"` / `"Stop & use time"`, `"Use last set values"`, and `"Finish workout"`.
  - Reorder group (`WorkoutExerciseCard.tsx:52-56`): `role="group"` named `"Reorder <Exercise>"` with `"Move <Exercise> up"`, `"Move <Exercise> down"`, and `"Remove <Exercise>"`. Logged sets sit in `<ol aria-label="Sets for <Exercise>">` (`line 60`).
- **Unit-test helper pattern for adding exercises (`src/WorkoutLogger.test.tsx:60-67`):** Select the exercise checkbox, click `"Add (1)"`, and wait for the dialog to close (`"Add exercises"` remains enabled while repository writes finish, and pending exercises are passed via `addingExerciseIds` so reopening the picker lists them as disabled `"Added"`):
  ```ts
  fireEvent.click(screen.getByRole('button', { name: 'Add exercises' }))
  const picker = await screen.findByRole('dialog', { name: 'Add exercises' })
  fireEvent.click(await within(picker).findByRole('checkbox', { name }))
  fireEvent.click(within(picker).getByRole('button', { name: /^Add \(1\)$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add exercises' })).toBeNull())
  ```

### Navigation (`src/App.tsx:21-26, 98-105, 166-174`)
- `<nav aria-label="Main navigation">` contains four buttons: `"Home"`, `"History"`, `"Exercises"`, `"Settings"` (`aria-current="page"` marks the active screen).
- Workout is not a bottom-nav tab; open it from Home via `"Start an empty workout"`, `"Resume workout"`, or a template preview's `"Start workout"`, or via `"Workout"` in `ActiveTimerBanner` (`ActiveTimerBanner.tsx:167`; `"Start a workout"` in empty History navigates to Home).
- Header theme toggle: `"Switch to dark theme"` / `"Switch to light theme"` with `aria-pressed`.

### Settings (`src/SettingsPanel.tsx:273-388`)
- Preferences: `"Load unit"`, `"Default rest between sets (seconds)"`, `"Save rest time"`, fieldset `"Theme"` (`"Light"` / `"Dark"` radios).
- Backup & restore: `"Download backup (JSON)"`, `"Download workout history (CSV)"`, file input `"Choose backup file"`. Selecting a valid backup reveals `"Import preview"` with `"Merge into this device"`, `"Replace all"`, and `"Cancel import"`.
- Data protection: `"Keep data on this device"` (rendered when `navigator.storage.persist` is available and not yet granted).

### History (`src/WorkoutHistory.tsx`)
- **List (`lines 145-180`):** `h1` `"History"`, `listitem` cards with workout title (`displayWorkoutName(workout)`—stored name or local start-time auto-name fallback), duration, `"N exercise(s) · M set(s)"`, and exercise names.
- **Detail (`lines 284-415`):** back button (`"← Back to history"` or `"← Back to exercise history"`), `"Edit workout details"` (`"Workout name"`, `"Workout notes"`, `"Save details"`, `"Cancel"`), `"Delete workout"`, exercise heading buttons (`<Exercise>`) that open Exercise History (`"← Back to workout"`), and set row buttons `aria-label="Edit set N of <Exercise>"` / `aria-label="Delete set N of <Exercise>"`.
- **History set editor (`lines 195-242`):** Renders a `<form>` (not a `<fieldset>`), with labels `Reps`, `Duration (seconds)`, `Load adjustment (kg)` / `Load adjustment (lb)`, `Rest after (seconds)`, `Notes`, and buttons `"Save set"` / `"Cancel"`.

### Signed Loads: UI vs CSV
- **UI (`formatLoad` in `src/domain/units.ts:14-22`):** Positive values prefix `+` (`+20 kg`), zero has no sign (`0 kg`), `undefined` renders `'—'`, and negative (assistance) values use Unicode minus **U+2212** (`−10 kg`, `\u2212`), **not** ASCII `-`.
- **CSV (`buildWorkoutCsv` in `src/storage/backup.ts:358-380`):** Numeric load cells use standard JS number formatting with ASCII `-` (e.g. `-10`). Formula-injection quoting (`'` prefix) applies only to string cells, not numeric load values.

### Status vs Alert Roles
- **`WorkoutLogger`** (`lines 454, 532`): Renders active-session feedback—confirmations (`"Set saved."`, `"Exercise added."`, `"2 exercises added."`), partial-add messages, and validation/repository errors—in `<p className="workout-message" role="status">` (`line 532`), and uses `role="alert"` only if initial load fails with no active workout (`line 454`).
- **`HomeDashboard`**, **`TemplateEditor`**, and **`ExercisePicker`**: Use `role="status"` for loading/result-count states and `role="alert"` for load, target-set truncation, and validation errors.
- **`SettingsPanel`** (`lines 269, 295, 297, 325-326, 340-341, 385-386`): Uses `role="alert"` for errors and `role="status"` for save/export/import/persistence confirmations.
- **`WorkoutHistory`** (`lines 152-153, 236, 287, 293, 346, 358, 439-440`): Uses `role="status"` for `"Loading…"` states and `role="alert"` for load, action, and form errors.
- **`ExerciseCatalog`** & **`ExerciseForm`** (`ExerciseCatalog.tsx:125`, `ExerciseForm.tsx:107`): Use `role="alert"` for load and form validation errors.
- **`ActiveTimerBanner`** (`line 147`): Always mounts `<div className="sr-only" role="status">` for screen-reader timer announcements.

## 6. In-App Dialogs (`useConfirm`)

`useConfirm()` in `src/ConfirmDialog.tsx` (`lines 128-193`) replaces `window.confirm` and `window.prompt`—stubbing browser globals will have no effect.

- Renders `<div role="dialog" aria-modal="true" aria-labelledby={titleId}>` where `<h2>` provides the dialog's accessible name.
- Initial focus lands on `"Cancel"` (confirm) or the `<input type="text">` (prompt). `Escape` or backdrop `mouseDown` cancels; closing restores focus to the trigger.
- Helper pattern used in `src/WorkoutLogger.test.tsx:722-723` (see also `WorkoutHistory.test.tsx:220-253`, `SettingsPanel.test.tsx:309`):
  ```ts
  const confirmDialog = async (name: RegExp, button: string) =>
    fireEvent.click(within(await screen.findByRole('dialog', { name })).getByRole('button', { name: button }))

  // Confirm or cancel:
  await confirmDialog(/remove this set/i, 'Remove set')
  await confirmDialog(/finish this workout/i, 'Cancel')
  ```
- For prompt dialogs (e.g. `"Save as template"` in `WorkoutLogger.tsx:338` or `"New folder"` in `HomeDashboard.tsx:45`), query `await screen.findByRole('dialog', { name: /save as template/i })`, change `getByLabelText('Template name')`, and click `"Save template"`.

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

- **Domain validation (`src/domain/validation.ts:21-32`):**
  - `MAX_REPS = 10_000` (whole integer `1..10_000`)
  - `MAX_DURATION_SECONDS = 86_400` (whole integer `1..86_400`)
  - `MAX_REST_SECONDS = 86_400` (whole integer `0..86_400` for per-set rest, exercise rest, and legacy backup import)
  - `MAX_DEFAULT_REST_SECONDS = 3_600` (whole integer `0..3_600` in UI and `saveDefaultRestSeconds`; imported legacy preferences above `3_600` clamp to `3_600`)
  - `MAX_ORDER = 100_000` (whole integer `0..100_000`; `createTemplateFolder` reindexes existing folders to `0..n-1` on overflow)
  - `MAX_LOAD_ADJUSTMENT_KG = 2_000` (finite number in `[-2_000, 2_000]` kg)
  - `MAX_TEMPLATE_NAME_LENGTH = 80`, `MAX_FOLDER_NAME_LENGTH = 60`
  - `MAX_TEMPLATE_EXERCISES = 50`, `MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE = 50`, `MAX_TOTAL_TEMPLATE_TARGET_SETS = 20_000`
  - `DUPLICATE_TEMPLATE_EXERCISES` (duplicate catalog `exerciseId`s within one template are rejected)
- **Backup validation (`src/storage/backup.ts:21-37`):**
  - `MAX_BACKUP_BYTES = 20 * 1024 * 1024` (20 MiB UTF-8 byte cap; `SettingsPanel` also checks `file.size` before reading)
  - `MAX_BACKUP_DEPTH = 8` (checked structurally before `JSON.parse`)
  - `BACKUP_RECORD_LIMITS`: `exercises: 5_000`, `workouts: 20_000`, `workoutExercises: 200_000`, `sets: 1_000_000`, `templates: 1_000`, `templateFolders: 1_000` (optional in `formatVersion: 1`), `templateExercises: MAX_TEMPLATE_EXERCISES` (`50`), `targetSets: 1_000` (on `workoutExercises`; template exercises enforce `MAX_TEMPLATE_TARGET_SETS_PER_EXERCISE = 50` and `MAX_TOTAL_TEMPLATE_TARGET_SETS = 20_000`), `starterExerciseIds: 5_000`
  - `BACKUP_TEXT_LIMITS`: `id: 100`, `name: 200` (legacy template names up to `200` characters validate and truncate to `80` characters on `importBackup`), `notes: 5_000`, `timestamp: 100`
  - Forbidden keys/IDs: `'__proto__'`, `'constructor'`, `'prototype'`, and `Object.prototype` keys (`backup.ts:37, 99-101`).

## 9. Pitfalls

- **In-flight exercise additions (`src/WorkoutLogger.tsx:39-40, 127-136, 535`):** `"Add exercises"` and existing `"Add set N"` buttons remain enabled while repository writes from `ExercisePicker` are still saving. Pending exercise IDs are tracked in `addingExerciseIds` and passed into `disabledExerciseIds`, so reopening the picker before the save resolves already shows those exercises disabled as `"Added"` (`WorkoutLogger.test.tsx:571-607`); wait on `findByRole('group', { name: /<Exercise> — new set/i })` before interacting with the newly added section's inputs.
- **Async history enrichment after adding exercises (`src/WorkoutLogger.tsx:175-194`):** `loadExerciseHistory(entry)` runs in the background after an exercise section is added to populate `"Use last set values"` and `"Logged bests:"`. Await `findByRole('button', { name: /use last set values/i })` before clicking prefill, and note that sets saved before enrichment resolves merge via `Math.max` (`WorkoutLogger.test.tsx:155-185`).
- **Initial load & set-save disabled states:** On Home, `"Start an empty workout"` is `disabled` until `HomeDashboard` finishes loading (`HomeDashboard.tsx:100`). In `WorkoutLogger`, `"Add set N"` disables while a set write is in flight—wait for `"Add set N+1"` before logging the next set. In `SettingsPanel`, preference controls stay `disabled={!loaded}` until `getPreferences()` resolves (`SettingsPanel.test.tsx:51`).
- **`lb` rounding & lossless edits (`src/domain/loadInput.ts:7-19`):** Loads are stored in `kg`. `formatLoadInput` rounds `lb` inputs to 2 decimal places, while `parseLoadInput(raw, initialRaw, originalKg, unit)` keeps `originalKg` untouched when `raw.trim() === initialRaw` so editing only reps or notes never causes kg/lb drift (`WorkoutLogger.test.tsx:656-686`).
- **`deleteSetAndRenumber` (`src/storage/repository.ts:689-713`):** Both `WorkoutLogger` and `WorkoutHistory` call `repository.deleteSetAndRenumber(id)` (not `deleteSet`), which deletes the set and renumbers sibling `order` values to `0..n-1` in one readwrite transaction. Spy on `deleteSetAndRenumber` when testing set-deletion failures (`WorkoutLogger.test.tsx:743`, `WorkoutHistory.test.tsx:233`).
- **CRLF line endings:** Repository files use Windows CRLF (`\r\n`, `core.autocrlf=true`), and `buildWorkoutCsv` joins rows with `\r\n` (`src/storage/backup.ts:379`). Split CSV output on `\r\n` (or `/\r?\n/`) in assertions.
- **Large files:** `src/storage/repository.test.ts` (~39 KB), `src/WorkoutLogger.test.tsx` (~37 KB), `src/style.css` (~34 KB), `src/storage/repository.ts` (~32 KB), `src/WorkoutLogger.tsx` (~27 KB), and `src/WorkoutHistory.tsx` (~25 KB) exceed 20 KB. Always `grep` with line numbers first and read narrow line ranges.
