# User Acceptance Testing (UAT)

This document tracks user acceptance feedback, formal acceptance criteria, automated end-to-end test traceability, and an optional reference checklist for **Strong at Home** ([`https://bcsotty.github.io/StrongAtHome/`](https://bcsotty.github.io/StrongAtHome/)).

## 1. Purpose and How UAT Works

The acceptance criteria in this document exist so the Test Engineer can create, run, and validate automated Playwright specs; those automated specs are the acceptance gate. The user does **not** run or maintain the UAT checklist, though they may glance at this document as a reference for what to check in the next iteration.

UAT follows a four-step loop:

1. **User reports feedback:** After exercising with or trying the deployed PWA on an iPhone, the user reports workflow friction, missing capabilities, or layout/accessibility issues.
2. **Criteria are recorded here:** Feedback is distilled into numbered, testable acceptance criteria (`UAT-1`, `UAT-2`, …) in this document, alongside explicit out-of-scope boundaries.
3. **Automated UAT specs serve as the acceptance gate:** The Test Engineer creates, runs, and validates end-to-end Playwright specs in `e2e/uat-*.e2e.ts` (following the `e2e/*.e2e.ts` naming convention in [`docs/TESTING.md`](TESTING.md) so Vitest does not collect them), mapping each spec back to its `UAT-*` ID in the traceability matrix below.
4. **Next real-world trial feeds the next iteration:** After automated specs pass and deploy, the user uses the updated app as usual (optionally glancing at Section 5 as a reference) and shares any new feedback for the next round.

---

## 2. Feedback Log

### 2026-11-29 — Initial iPhone trial on deployed PWA

After testing the live GitHub Pages deployment on an iPhone, the user reported five workflow issues modelled on a reference iOS workout tracker:

1. **Pre-planning routines requires starting a live session:** Templates can currently only be saved from inside an active workout (`Save workout as template`), making it impossible to build and organize routines ahead of time without creating a dummy workout.
2. **Templates are hidden in a single pre-start dropdown instead of a Home dashboard:** Rather than choosing from one `<select>` after leaving Home, the Home screen should act as a workout launcher with a quick-start action for a blank session, a `+ Template` button, folder creation/management controls, collapsible folder sections with counts (for example, `5-day (5)` and unfiled `My Templates (5)`), and a 2-column grid of template cards showing the template title, exercise summary, `…` action menu, and relative last-performed time (such as `13 days ago`).
3. **Blank workouts shouldn't ask for a name up front:** User-entered names should only be required for templates. Starting an empty workout should immediately create a session named automatically from the local time of day (for example, `Early morning workout` or `Afternoon workout`).
4. **Selecting a template should preview its exercises before starting:** Tapping a template should open a preview sheet with a close (`X`) control, template name, `Edit` action, relative `Last Performed` timestamp, one row per exercise formatted like `4 × Bench Press (Barbell)` with its body part underneath, and a `Start Workout` primary action.
5. **Adding exercises uses a single long dropdown instead of a searchable modal picker:** Replacing the `<select>` of every catalog exercise, adding movements should open a modal search sheet with close (`X`), `New`, and `Add` header controls, a text search input, body-part and category/equipment filters, a sort toggle, letter-grouped results with an A–Z index rail, and inline creation of a new exercise without leaving the picker.

### 2026-11-29 (round 2) — Second iPhone trial

1. Auto-naming time windows need shifting: Early morning 00:00–05:59, Morning 06:00–11:59; the rest unchanged.
2. The template editor has a Folder dropdown but no way to create a folder there.
3. After searching in the exercise picker, tapping an exercise closes the keyboard, so the user must re-tap search to change the query.
4. Saving a template forces reps for every set. That should never be required for templates. For workouts, the app should ask whether to discard incomplete sets instead of forcing values.
5. No gap between the template tiles and the dashboard summary card.
6. With the template preview open, the Home screen scrolls in the background.
7. In-progress workouts need a stopwatch (minutes and seconds; hours only when needed).
8. The rest timer plays no audio cue, and should send a notification when it finishes if the app isn't open.
9. When the workout is minimized, the rest timer keeps running, but tapping it doesn't return to the workout.
10. Set entry feels bulky. The user wants a compact table modeled on the Strong iOS app (from screenshots):
    - The header shows the workout name with a "…" menu, the date, and an elapsed stopwatch below it.
    - Each exercise has Set / Previous / lb / Reps / ✓ columns, and ✓ marks a set done.
    - Rest rows between sets are individually adjustable.
    - "+ Add Set (2:00)" adds a row using the default rest.
    - Swiping left on a set or a rest row deletes it; removing rests supports supersets.
    - Previous shows what was done for that set last time, and the inputs prefill with previous values.
    - The ↑/↓ reorder arrows stay.
11. Drag and drop templates between folders on Home.

---

## 3. Acceptance Criteria

- **UAT-1 Create templates without a workout:**
  - The Home dashboard has "+ Template", which opens a template editor: a required name (≤ 80 characters), an optional folder, exercises added via the exercise picker, per-exercise target sets (reps, duration or signed load, depending on the measurement mode) and rest seconds, reorder and remove, and Save.
  - Saving creates no workout.
  - Existing templates can be edited, duplicated, moved to a folder, and deleted with an in-app confirm.
- **UAT-2 Dashboard:**
  - Home shows "Start an empty workout" (or "Resume workout" when one is in progress) and a Templates section with "+ Template" and "New folder".
  - Folders show name and count, are collapsible, and have a "…" menu with Rename and Delete; deleting a folder moves its templates to unfiled.
  - Unfiled templates appear under "My templates (n)".
  - Template cards show the name, an exercise summary and the last-performed date ("Never" when unused), plus a "…" menu with Edit, Duplicate, Move to folder and Delete. Last performed is per template: the most recent completion time of a workout started from that template. It is never derived from exercise history, so templates that share exercises have independent dates. Duplicated templates show Never until used; in-progress workouts don't count.
  - Works at 375–390px in light and dark.
- **UAT-3 Auto-naming (revised 2026-11-29):**
  - Starting an empty workout asks for no name. The name comes from local start time:
    - 00:00–05:59 Early morning workout
    - 06:00–11:59 Morning workout
    - 12:00–16:59 Afternoon workout
    - 17:00–20:59 Evening workout
    - 21:00–23:59 Night workout
  - "Late night workout" is retired; names already stored on old workouts are kept.
  - Template-started workouts use the template name.
  - The name stays editable in workout details.
  - Older unnamed workouts display an auto name in History.
- **UAT-4 Template preview:**
  - Tapping a template card opens an accessible dialog with Close, the template name, an Edit action, and "Last performed: <relative date | Never>". Last performed is per template: the most recent completion time of a workout started from that template. It is never derived from exercise history, so templates that share exercises have independent dates. Duplicated templates show Never until used; in-progress workouts don't count.
  - It shows one row per exercise, "N × <exercise name>" with the body part underneath.
  - A "Start workout" button starts the workout and opens it.
  - If another workout is in progress, the button is replaced by "Resume current workout" with an explanation.
- **UAT-5 Exercise picker:**
  - Used both in active workouts and in the template editor. It's a full-height accessible dialog with Close, New and "Add (n)".
  - It has a search field, Body part and Equipment filters, an A–Z/Z–A sort toggle, letter-grouped results and an A–Z jump index.
  - It supports multi-select. Exercises already added show as disabled "Added".
  - The empty state offers "Create “<query>”".
  - New opens the exercise form inline and auto-selects the created exercise.
  - The single long dropdown is removed.
- **UAT-6 Create a folder from the template editor:**
  - The editor has a "New folder" button next to Folder that opens the in-app prompt.
  - The created folder is selected and the unsaved draft is preserved.
  - Cancel changes nothing.
  - Names are limited to 60 characters.
  - The folder appears on Home after saving.
- **UAT-7 Picker keeps the search keyboard:**
  - While the search field is focused, selecting or unselecting results keeps focus (and the keyboard) in the search field and keeps the query.
  - A "Clear search" button clears the query and keeps focus.
  - Keyboard and VoiceOver checkbox activation still work.
- **UAT-8 Optional template targets:**
  - A template saves with blank reps, duration, or load.
  - Values that are entered are still validated.
  - Blank sets still count toward "N ×" and become planned set rows when the template is started.
- **UAT-9 Finish with incomplete sets:**
  - Finishing with unchecked sets opens an in-app confirmation that states how many sets are incomplete. Confirming discards them, removes exercises left with no completed sets, and completes the workout.
  - Cancel returns to the workout unchanged.
  - If no set is complete, the dialog offers to discard the whole workout, so no empty workout is saved.
  - The app never forces the user to enter values.
- **UAT-10 Dashboard spacing:**
  - A visible gap (≥16 px) separates the template grid from the workout summary card at 375–390 px in light and dark.
- **UAT-11 Background locked under dialogs:**
  - While the template preview, Move-to-folder sheet, confirm/prompt dialogs, or exercise picker are open, the page behind does not scroll by touch or wheel.
  - The scroll position is restored on close.
  - The dialog's own content scrolls when it is taller than the screen.
- **UAT-12 Workout stopwatch:**
  - The active workout shows the date with the elapsed time under it (m:ss, or h:mm:ss after an hour), measured from the workout start.
  - The elapsed time survives navigation and reload.
  - A compact elapsed time stays visible in a sticky workout toolbar next to Finish.
  - Completed workouts show their final duration.
- **UAT-13 Rest timer alerts:**
  - When a rest countdown reaches 0 while the app is open, an audible cue plays (Settings toggle, on by default) and the screen-reader status announces it.
  - When notifications are enabled in Settings and permission is granted, a system notification ("Rest finished — <exercise>") is shown if the app is in the background but still running.
  - Documented limitation: iOS can deliver a notification to a suspended or closed PWA only through Web Push sent from a server, which needs a decision (no backend today).
- **UAT-14 Minimized workout bar:**
  - Whenever a workout is in progress and the user is on another screen, a bar above the bottom navigation shows the workout name, elapsed time, and any rest countdown.
  - Tapping the bar (anywhere except Skip / +15s) opens the workout. The rest controls work from the bar.
- **UAT-15 Compact set logging:**
  - Each exercise shows a column header (Set, Previous, load unit, Reps/Time, ✓) and one compact row per set with inline inputs.
  - ✓ marks a set done (the row is highlighted) and starts that set's rest. Unchecking reverts it.
  - A rest row between sets shows its duration, can be tapped to edit that one rest, and can be swiped left to remove it.
  - Sets can be swiped left to delete them, and the remaining sets renumber.
  - "+ Add Set (m:ss)" adds a row using the exercise's default rest.
  - The set-number menu offers Delete set, Remove/Add rest timer, and Toggle load sign (±) as non-swipe alternatives.
  - The ↑/↓ reorder buttons remain.
  - At 375 px there is no horizontal overflow and touch targets are ≥44 px, in light and dark.
- **UAT-16 Previous values and prefill:**
  - "Previous" shows, per set number, what was done in the most recent completed workout containing that exercise (e.g. "+15 lb × 9", "9 reps", "1:30", or "—").
  - New rows prefill from that previous set, otherwise from the template target.
  - Starting from a template creates its target set rows.
  - Adding an exercise creates as many rows as last time (at least one), prefilled.
- **UAT-17 Drag templates between folders:**
  - Long-press a template card to lift it, drag it onto another folder or My templates (the target is highlighted), and drop to move it.
  - Normal scrolling and tap-to-preview are unchanged.
  - Collapsed folders accept drops, and My templates accepts drops even when empty.
  - "Move to folder" in the card's "…" menu remains the accessible alternative.
  - Works with touch and mouse.
- **Out of scope (round 1):** exercise reference links (wanted next), supersets, exercise images/illustrations, per-exercise instruction ("?") pages, and a separate Profile/Measure tab. Deferred items are tracked under [Future enhancements (backlog) in `PLAN.md`](../PLAN.md#future-enhancements-backlog).
- **Out of scope (round 2):**
  - Notifications delivered to a closed or suspended app, which need a Web Push server (pending a decision).
  - Superset grouping beyond removable rests.
  - Updating a template automatically from a finished workout.
  - Drag-to-reorder of exercises (the arrows are kept).
  - Per-set notes in the compact rows (existing notes data is preserved).
  - The exercise reference links already in the backlog.

---

## 4. Traceability Matrix

| ID | Criterion | Automated spec | Tests | Status |
| --- | --- | --- | --- | --- |
| `UAT-1` | Create templates without a workout | `e2e/uat-1-create-template.e2e.ts` | 6 | Automated: passing (2026-11-29) |
| `UAT-2` | Dashboard | `e2e/uat-2-dashboard.e2e.ts` | 10 (1 iPhone-only) | Automated: passing (2026-11-29) |
| `UAT-3` | Auto-naming | `e2e/uat-3-auto-naming.e2e.ts` | 6 | Revised 2026-11-29: spec update pending |
| `UAT-4` | Template preview | `e2e/uat-4-template-preview.e2e.ts` | 8 | Automated: passing (2026-11-29) |
| `UAT-5` | Exercise picker | `e2e/uat-5-exercise-picker.e2e.ts` | 9 (1 iPhone-only) | Automated: passing (2026-11-29) |
| `UAT-6` | Create a folder from the template editor | `e2e/uat-6-editor-new-folder.e2e.ts` | — | Planned (round 2) |
| `UAT-7` | Picker keeps the search keyboard | `e2e/uat-7-picker-keyboard.e2e.ts` | — | Planned (round 2) |
| `UAT-8` | Optional template targets | `e2e/uat-8-optional-targets.e2e.ts` | — | Planned (round 2) |
| `UAT-9` | Finish with incomplete sets | `e2e/uat-9-finish-incomplete.e2e.ts` | — | Planned (round 2) |
| `UAT-10` | Dashboard spacing | `e2e/uat-10-dashboard-spacing.e2e.ts` | — | Planned (round 2) |
| `UAT-11` | Background locked under dialogs | `e2e/uat-11-scroll-lock.e2e.ts` | — | Planned (round 2) |
| `UAT-12` | Workout stopwatch | `e2e/uat-12-workout-stopwatch.e2e.ts` | — | Planned (round 2) |
| `UAT-13` | Rest timer alerts | `e2e/uat-13-rest-alerts.e2e.ts` | — | Planned (round 2) |
| `UAT-14` | Minimized workout bar | `e2e/uat-14-minimized-workout.e2e.ts` | — | Planned (round 2) |
| `UAT-15` | Compact set logging | `e2e/uat-15-compact-sets.e2e.ts` | — | Planned (round 2) |
| `UAT-16` | Previous values and prefill | `e2e/uat-16-previous-prefill.e2e.ts` | — | Planned (round 2) |
| `UAT-17` | Drag templates between folders | `e2e/uat-17-template-drag.e2e.ts` | — | Planned (round 2) |
| `Visual` | Mobile overflow, touch targets, and contrast audit (light & dark) | `e2e/uat-visual.e2e.ts` | 14 ((5 screens + 2 negative controls) × 2 themes, iPhone-only) | Automated: passing (2026-11-29) |

> **Note:** Planned round-2 spec files above are initial filenames; the Test Engineer may consolidate files later, and this document will be resynced after implementation.

### Automated Suite Summary (`2026-11-29`)

> **Note:** Counts below reflect the completed round-1 baseline; round-2 test counts will be updated after implementation.

- **Playwright E2E (`npm run test:e2e`):** **105 passed / 17 skipped** across the `iphone` and `desktop` projects (`61` test definitions across `11` `e2e/*.e2e.ts` specs = `122` project runs; shared UAT helpers in `e2e/uatHelpers.ts`). All **17 skipped** runs are iPhone-only checks that skip themselves on the `desktop` project via `test.skip(testInfo.project.name !== 'iphone', …)`—every one of them runs and passes on the `iphone` project:
  - `e2e/accessibility-smoke.e2e.ts`: bottom-nav 44×44 CSS px target test (`1`)
  - `e2e/uat-2-dashboard.e2e.ts`: two-column template card grid test (`1`)
  - `e2e/uat-5-exercise-picker.e2e.ts`: no-horizontal-overflow and ≥ 44px controls test (`1`)
  - `e2e/uat-visual.e2e.ts`: 5 UAT screens plus 2 negative controls in both light and dark themes (`14`)
- **Supporting Vitest unit & component specs (`npm test`, 420 passed across 29 files):**
  - `src/domain/workoutNames.test.ts` — local time-of-day workout auto-naming and display fallback for legacy unnamed workouts (`UAT-3`)
  - `src/ExercisePicker.test.tsx` — searchable modal picker, body-part/equipment filters, sort toggle, A–Z jump index, multi-select, disabled `"Added"` rows, and inline creation (`UAT-5`)
  - `src/HomeDashboard.test.tsx` — quick start/resume, folder CRUD & collapse, template cards, `…` action menus, move sheet, preview dialog, and per-template last-performed dates (`UAT-1`, `UAT-2`, `UAT-4`)
  - `src/TemplateEditor.test.tsx` — standalone create/edit, folder selection, picker integration, target sets across measurement modes, reorder/remove, and validation/set-cap errors (`UAT-1`)
  - `src/storage/templateRepository.test.ts` — `TemplateRepository` CRUD, duplicate naming, folder unfiling and order-overflow reindexing, per-template `lastPerformedAt`, and template/set limits (`UAT-1`, `UAT-2`, `UAT-4`)
- **Touch-target decision (WCAG 2.5.8):** Picker row checkboxes (`<input type="checkbox">`) are `24×24px` visually, but sit inside a full-width `56px`-tall `<label class="picker-row">`. Because activating any part of the `<label>` toggles the checkbox, the row `<label>` is the effective hit target. `e2e/uat-visual.e2e.ts` evaluates label-aware effective bounding boxes (`closest('label')` or `label[for]`) and verifies the auditor with two negative controls per theme: a `20×20px` button and low-contrast text are flagged, whereas a `24px` checkbox inside a full-width `56px` `<label>` passes.

---

## 5. Reference checklist (optional, not maintained by the user)

Quick-glance notes for spot-checking behaviors on an iPhone (375–390 px, iOS Safari or Home Screen PWA, light/dark themes, VoiceOver). Automated Playwright specs in Section 4 are the acceptance gate.

- **UAT-1 — Create templates without a workout**
  - Create a template from Home (**+ Template**) with exercises across measurement modes, sets/rests, reorder/remove, and folder selection; saving creates zero workouts.
  - Edit, duplicate, move, and delete a template via in-app dialogs.
- **UAT-2 — Dashboard**
  - Check **Start an empty workout** / **Resume workout**, folder collapse/rename/delete (moving templates to **My templates (n)**), and the 2-column card grid at 375–390 px in light and dark.
  - Check per-template last-performed dates and card **…** menus (**Edit**, **Duplicate**, **Move to folder**, **Delete**) without triggering preview.
- **UAT-3 — Auto-naming**
  - Starting an empty workout opens immediately with the local time-of-day name (`Early morning` 00:00–05:59, `Morning` 06:00–11:59, `Afternoon` 12:00–16:59, `Evening` 17:00–20:59, `Night` 21:00–23:59), while template workouts use the template name.
  - Names stay editable in workout details, older unnamed workouts show an auto-name in History, and stored names on old workouts are kept.
- **UAT-4 — Template preview**
  - Tapping a template card opens a dialog with **Close**, **Edit**, per-template `Last performed`, and `"N × <exercise name>"` rows with body parts underneath.
  - **Start workout** starts and opens the workout (or switches to **Resume current workout** when one is already active).
- **UAT-5 — Exercise picker**
  - Open the picker from an active workout and the template editor; check search, **Body part** / **Equipment** filters, **A–Z / Z–A** sort, A–Z jump index, multi-select (`Add (n)`), and disabled `"Added"` rows.
  - Create an exercise inline via **New** or empty-state **Create “<query>”** and confirm it auto-selects.
- **UAT-6 — Create a folder from the template editor**
  - Tap **New folder** next to Folder in the template editor to create and select a folder (≤ 60 chars) while preserving the unsaved draft; verify Cancel changes nothing and the folder appears on Home after saving.
- **UAT-7 — Picker keeps the search keyboard**
  - With the picker search focused, tap results on/off and tap **Clear search**, confirming focus and the on-screen keyboard stay in the search field and VoiceOver/keyboard activation still work.
- **UAT-8 — Optional template targets**
  - Save a template with blank reps, duration, or load; confirm entered values are validated, blank sets count toward `"N ×"`, and starting the template creates those planned set rows.
- **UAT-9 — Finish with incomplete sets**
  - Tap **Finish** with unchecked sets (and with zero completed sets) to confirm the in-app dialog offers to discard incomplete sets—or discard an empty workout—without forcing values, while Cancel leaves the workout unchanged.
- **UAT-10 — Dashboard spacing**
  - Check Home at 375–390 px in light and dark to see a ≥ 16 px gap between the template grid and the workout summary card.
- **UAT-11 — Background locked under dialogs**
  - Open template preview, Move-to-folder, confirm/prompt dialogs, and the exercise picker; verify the backdrop does not scroll, tall dialog content scrolls internally, and scroll position restores on close.
- **UAT-12 — Workout stopwatch**
  - Check the elapsed stopwatch (`m:ss`, or `h:mm:ss` past an hour) under the workout date and in the sticky Finish toolbar across navigation/reload, plus final duration on completed workouts.
- **UAT-13 — Rest timer alerts**
  - Let a rest timer finish in the foreground to check the audible cue (Settings toggle) and screen-reader announcement, and in the background (with app still running and notifications enabled) to check `"Rest finished — <exercise>"`.
- **UAT-14 — Minimized workout bar**
  - Navigate to another screen during an active workout; verify **Skip** / **+15s** work on the bar above bottom navigation and tapping elsewhere on the bar reopens the workout.
- **UAT-15 — Compact set logging**
  - Log sets in the compact table (`Set`, `Previous`, load unit, `Reps`/`Time`, `✓`), checking inline rest edits, swipe-left delete on sets and rests, **+ Add Set (m:ss)**, the set-number menu alternatives, ↑/↓ exercise arrows, and 375 px layout/≥ 44 px targets.
- **UAT-16 — Previous values and prefill**
  - Start from a template or add a previously completed exercise; verify `Previous` shows per-set history from the most recent completed workout and rows prefill from previous values (or template targets).
- **UAT-17 — Drag templates between folders**
  - Long-press a template card to lift and drop it onto another folder (expanded or collapsed) or **My templates** (including when empty), confirming normal scroll, tap-to-preview, and **Move to folder** still work.
