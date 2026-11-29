# User Acceptance Testing (UAT)

This document tracks user acceptance feedback, formal acceptance criteria, automated end-to-end test traceability, and real-device iPhone sign-off for **Strong at Home** ([`https://bcsotty.github.io/StrongAtHome/`](https://bcsotty.github.io/StrongAtHome/)).

## 1. Purpose and How UAT Works

UAT follows a four-step loop:

1. **User reports feedback:** After exercising with or testing the deployed PWA on an iPhone, the user reports workflow friction, missing capabilities, or layout/accessibility issues.
2. **Criteria are recorded here:** Feedback is distilled into numbered, testable acceptance criteria (`UAT-1`, `UAT-2`, …) in this document, alongside explicit out-of-scope boundaries.
3. **Automated UAT specs verify behavior:** End-to-end Playwright specs live in `e2e/uat-*.e2e.ts` (following the `e2e/*.e2e.ts` naming convention in [`docs/TESTING.md`](TESTING.md) so Vitest does not collect them) and map back to each `UAT-*` ID in the traceability table below.
4. **Human check on a real iPhone closes the loop:** Once automated tests pass and deploy, each criterion is re-tested on a physical iPhone (iOS Safari, Home Screen standalone PWA, light/dark themes, and VoiceOver) using the checklist in Section 5.

---

## 2. Feedback Log

### 2026-11-29 — Initial iPhone trial on deployed PWA

After testing the live GitHub Pages deployment on an iPhone, the user reported five workflow issues modelled on a reference iOS workout tracker:

1. **Pre-planning routines requires starting a live session:** Templates can currently only be saved from inside an active workout (`Save workout as template`), making it impossible to build and organize routines ahead of time without creating a dummy workout.
2. **Templates are hidden in a single pre-start dropdown instead of a Home dashboard:** Rather than choosing from one `<select>` after leaving Home, the Home screen should act as a workout launcher with a quick-start action for a blank session, a `+ Template` button, folder creation/management controls, collapsible folder sections with counts (for example, `5-day (5)` and unfiled `My Templates (5)`), and a 2-column grid of template cards showing the template title, exercise summary, `…` action menu, and relative last-performed time (such as `13 days ago`).
3. **Blank workouts shouldn't ask for a name up front:** User-entered names should only be required for templates. Starting an empty workout should immediately create a session named automatically from the local time of day (for example, `Early morning workout` or `Afternoon workout`).
4. **Selecting a template should preview its exercises before starting:** Tapping a template should open a preview sheet with a close (`X`) control, template name, `Edit` action, relative `Last Performed` timestamp, one row per exercise formatted like `4 × Bench Press (Barbell)` with its body part underneath, and a `Start Workout` primary action.
5. **Adding exercises uses a single long dropdown instead of a searchable modal picker:** Replacing the `<select>` of every catalog exercise, adding movements should open a modal search sheet with close (`X`), `New`, and `Add` header controls, a text search input, body-part and category/equipment filters, a sort toggle, letter-grouped results with an A–Z index rail, and inline creation of a new exercise without leaving the picker.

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
- **UAT-3 Auto-naming:**
  - Starting an empty workout asks for no name. The name comes from local start time:
    - 00:00–04:59 Late night workout
    - 05:00–08:59 Early morning workout
    - 09:00–11:59 Morning workout
    - 12:00–16:59 Afternoon workout
    - 17:00–20:59 Evening workout
    - 21:00–23:59 Night workout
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
- **Out of scope (for this UAT round):** exercise reference links (wanted next), supersets, exercise images/illustrations, per-exercise instruction ("?") pages, and a separate Profile/Measure tab. Deferred items are tracked under [Future enhancements (backlog) in `PLAN.md`](../PLAN.md#future-enhancements-backlog).

---

## 4. Traceability Matrix

| ID | Criterion | Automated spec | Tests | Status |
| --- | --- | --- | --- | --- |
| `UAT-1` | Create templates without a workout | `e2e/uat-1-create-template.e2e.ts` | 6 | Automated: passing (2026-11-29) |
| `UAT-2` | Dashboard | `e2e/uat-2-dashboard.e2e.ts` | 10 (1 iPhone-only) | Automated: passing (2026-11-29) |
| `UAT-3` | Auto-naming | `e2e/uat-3-auto-naming.e2e.ts` | 6 | Automated: passing (2026-11-29) |
| `UAT-4` | Template preview | `e2e/uat-4-template-preview.e2e.ts` | 8 | Automated: passing (2026-11-29) |
| `UAT-5` | Exercise picker | `e2e/uat-5-exercise-picker.e2e.ts` | 9 (1 iPhone-only) | Automated: passing (2026-11-29) |
| `Visual` | Mobile overflow, touch targets, and contrast audit (light & dark) | `e2e/uat-visual.e2e.ts` | 14 ((5 screens + 2 negative controls) × 2 themes, iPhone-only) | Automated: passing (2026-11-29) |

### Automated Suite Summary (`2026-11-29`)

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
- **Manual iPhone / VoiceOver status:** **Open.** Automated coverage is green, and the real-device iPhone Safari, Home Screen PWA, and VoiceOver re-test in Section 5 remains open.

---

## 5. Manual iPhone Checklist (Including VoiceOver)

Run this checklist on a physical iPhone (375–390px portrait width) in both **iOS Safari** and the **installed Home Screen PWA**, checking **Light** and **Dark** themes. Confirm all interactive controls meet the 44×44px touch-target minimum and text inputs use ≥ 16px font size so iOS Safari does not auto-zoom.

### UAT-1 — Create templates without a workout
- [ ] Tap **+ Template** on Home; verify the template editor opens without starting an active workout or showing the active-timer banner.
- [ ] Submit with an empty name and verify clear inline validation; verify the name field enforces ≤ 80 characters without iOS auto-zoom.
- [ ] Add exercises across measurement modes (`Reps`, `Time`, `Reps + load`, `Time + load`), enter target sets (including positive and negative signed loads) and rest seconds, reorder exercises up/down, remove one exercise, optionally choose a folder, and tap **Save**.
- [ ] Check **History** and **Home** to confirm saving the template created zero workouts (active or completed).
- [ ] Edit, duplicate, move to a folder, and delete the template; verify **Delete** opens the in-app confirmation dialog (not `window.confirm`).
- [ ] **VoiceOver:** Verify the template editor heading, required name label/validation message, per-set target input labels (scoped per exercise and set number), reorder/remove button names, and focus return to the triggering control when closing or confirming deletion.

### UAT-2 — Dashboard
- [ ] Verify Home displays **Start an empty workout** when idle and switches to **Resume workout** when an unfinished session exists.
- [ ] Create a folder via **New folder**, assign templates to it, and verify unfiled templates appear under **My templates (n)**.
- [ ] Collapse and expand folders; open a folder's **…** menu to **Rename** and **Delete** it, confirming deleted-folder templates move into **My templates (n)** rather than being deleted.
- [ ] Inspect the 2-column template card grid at 375–390px in both **Light** and **Dark** themes: check card overflow/truncation, contrast, 44×44px tap targets on the card vs. its **…** button, exercise summary text, and per-template last-performed dates (`"Never"` on unused and newly duplicated templates, unaffected by in-progress workouts or shared exercises completed in other templates/empty workouts).
- [ ] Verify each template card's **…** menu exposes **Edit**, **Duplicate**, **Move to folder**, and **Delete** without accidentally triggering the card preview tap.
- [ ] **VoiceOver:** Verify folder toggle buttons announce name, count, and expanded/collapsed state (`aria-expanded`); verify card **…** menus and folder **…** menus have distinct accessible names (for example, including the template or folder name), trap or manage focus cleanly, and restore focus on dismissal.

### UAT-3 — Auto-naming
- [ ] Tap **Start an empty workout** and verify the active workout opens immediately with no name prompt, pre-populating the **Workout name** field in workout details with the time-of-day name matching the iPhone's local clock (`Late night`, `Early morning`, `Morning`, `Afternoon`, `Evening`, or `Night workout`), and that finishing the workout makes that auto name the completed screen heading and displays it in **History** and **Home**.
- [ ] Start a workout from a template and verify the **Workout name** field uses the template's name during the session and becomes the heading after finishing and in **History**.
- [ ] Edit the workout name inside workout details, save, complete the workout, and confirm the edited name becomes the completed heading and persists in **History** and **Home**.
- [ ] Import or inspect an older completed workout with an empty `name` and confirm **History** displays the local start-time auto-name instead of `"Workout"`.
- [ ] **VoiceOver:** Verify that during an active workout the editable **Workout name** field in workout details announces its pre-populated auto-named value, and that after finishing the workout its completed heading (as well as its **History** and **Home** entries) announces the workout name.

### UAT-4 — Template preview
- [ ] Tap a template card on Home (outside its **…** button) and verify the preview dialog opens with **Close**, the template name, **Edit**, and `"Last performed: Never"` (or the relative completion date of the most recent workout started from that specific template—confirming in-progress sessions, duplicated templates, and other templates sharing the same exercises do not affect it).
- [ ] Confirm every template exercise renders as `"N × <exercise name>"` with its body part (`Chest`, `Quads`, etc.) underneath.
- [ ] Tap **Start workout** when no session is active and verify it creates and opens the workout populated with the template's exercises, target sets, and rest prescriptions.
- [ ] Leave that workout in progress, return to Home, tap another template card, and verify **Start workout** is replaced by **Resume current workout** with clear explanatory copy.
- [ ] Tap **Edit** from the preview dialog and verify it transitions cleanly into the template editor.
- [ ] **VoiceOver:** Verify `role="dialog"` / `aria-modal="true"` keeps swipe navigation inside the preview sheet (background Home content is inert/unreachable), announces the dialog title and last-performed text, reads each `"N × <exercise name>"` row with its body part, and returns focus to the tapped template card when **Close** is activated.

### UAT-5 — Exercise picker
- [ ] Open the exercise picker from both an **active workout** and the **template editor**; confirm the old `<select>` exercise dropdown is gone in both screens.
- [ ] Verify the full-height sheet layout with the iOS virtual keyboard open and closed (safe-area insets, sticky header with **Close**, **New**, and **Add (n)**, scrollable results).
- [ ] Search by substring, filter by **Body part** and **Equipment**, toggle **A–Z / Z–A** sort order, and tap letters in the **A–Z jump index** to scroll to letter-grouped sections.
- [ ] Select multiple exercises and confirm the primary header action updates its count (`Add (2)`, `Add (3)`) and adds all selected movements in order; reopen the picker and confirm already-present exercises appear disabled with `"Added"`.
- [ ] Enter a search query with zero matches, tap **Create “<query>”**, verify the inline exercise form pre-fills the name, save the new exercise, and confirm it is automatically selected in the picker.
- [ ] Tap **New** from the picker header, create an exercise inline, and confirm it is auto-selected without losing prior multi-selections.
- [ ] **VoiceOver:** Verify modal focus containment inside the picker, accessible labels for search, **Body part**, **Equipment**, sort toggle (`aria-pressed` or clear state label), and **A–Z** index controls, clear selected/disabled (`"Added"`) state announcements on exercise rows, announcement or clear label update for **Add (n)**, and focus management when switching to and returning from the inline **New** exercise form.
