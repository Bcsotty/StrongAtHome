# Strong at Home

An iPhone-first, local-first workout log. The responsive app, Home workout dashboard with template folders and preview sheets, standalone template editor, searchable modal exercise picker, time-of-day workout auto-naming, exercise catalog, IndexedDB foundation, stopwatch/rest timers, light/dark themes, workout history, settings, JSON/CSV backup, browser accessibility pass, Playwright e2e + visual-audit suite, and GitHub Pages deployment workflow are implemented. Phase 7 UAT items (`UAT-1`…`UAT-5`) and their automated specs in [docs/UAT.md](docs/UAT.md) are merged and green; remaining work before next features is the manual iPhone + VoiceOver re-test; see [PLAN.md](PLAN.md#status-and-next-steps-updated-2026-11-29).

## Technology

- React + TypeScript + Vite
- IndexedDB repositories (`DATABASE_VERSION = 4`) store on-device exercise, workout, exercise-in-workout, set, template, template-folder, and preference records; there is no backend, account, sync, or network API.
- On first use, common bodyweight, dumbell, and barbell movements are added to the catalog without overwriting existing exercises. Equipment options are limited to Dumbell, Barbell, and Bodyweight.
- Starter body-part groups follow the directory taxonomy at [Muscle & Strength's exercise directory](https://www.muscleandstrength.com/exercises); the starter movements are brief names and category/equipment labels for the user's own log, not copied exercise instructions.
- Vite PWA plugin generates the web app manifest and service worker for an offline app shell.
- Active workouts and set changes are saved in IndexedDB as they are entered. Load adjustments are stored in kilograms; pound (`lb`) inputs round to 2 decimal places while leaving unchanged values at their exact stored kilograms. The light/dark theme preference is stored locally; use the moon/sun button in the header to switch themes.
- Build routines ahead of time with **+ Template** on Home (or save a logged workout as a template), organize them into collapsible folders, and preview their exercises before starting. Templates retain ordered exercises, set targets, and rest prescriptions, and track per-template last-performed completion dates. Each exercise can use the saved default rest (0–3600 seconds, initially 90 seconds), and any set can override it; the countdown starts after a set is saved.
- Add movements via the searchable **Add exercises** modal picker (multi-select, body-part/equipment filters, A–Z/Z–A sort, letter jump index, and inline creation); each exercise appears once per workout with all of its sets grouped in that section. Running stopwatches and rest countdowns remain in a sticky timer bar above navigation as you move between screens; skip-rest and +15-second controls are available there too.
- Time-based exercises have a stopwatch. Completed workout history is summarized into descriptive bests and accumulated set/repetition/time totals; no training advice is inferred.

## Features

- **Home dashboard:** one-tap **Start an empty workout** (or **Resume workout** when a session is active), **Templates** library with **+ Template** and **New folder**, collapsible folders and **My templates (n)**, 2-column template cards with exercise summaries, per-template last-performed dates, and `…` menus (Edit, Duplicate, Move to folder, Delete), template preview dialog (**Start workout** / **Resume current workout**), live stats (workouts, this week, day streak), and up to three recent sessions.
- **Template editor:** create or edit routines without starting a workout, choose an optional folder, add movements via the exercise picker, configure per-set targets (reps, duration, signed load) and rest seconds, and reorder or remove exercises.
- **Auto-named workouts:** empty sessions start immediately without a name prompt using local time-of-day names (`Late night`, `Early morning`, `Morning`, `Afternoon`, `Evening`, or `Night workout`); template-started sessions use the template name, workout names stay editable in session details, and legacy unnamed workouts display fallback auto-names in History and Home.
- **Searchable exercise picker:** full-height modal shared by active workouts and the template editor, with search, Body part and Equipment filters, A–Z/Z–A sort toggle, letter-grouped results and A–Z jump index, multi-select (`Add (n)`), disabled `Added` rows for exercises already present, and inline **New** / **Create “<query>”** exercise creation.
- **History:** completed workouts newest first, with detail view, editing of name/notes and sets, atomic set deletion and renumbering, workout deletion, and per-exercise history.
- **Settings & defaults:** load unit (`kg` or `lb`), default rest (`0–3600` seconds, shared with the inline Workout logger control), light/dark theme, and backup/restore.
- **JSON backup/restore:** merge or replace, with an import preview and validation limits (file size, depth, record counts, template/folder/target-set caps, text length, and numeric bounds; legacy backups without `templateFolders`, with `defaultRestSeconds` up to `86,400`, or with template names up to `200` characters still import, clamping `defaultRestSeconds` to `3600` and truncating template names to `80` characters).
- **CSV export:** completed sets for viewing in spreadsheet software.

## Accessibility

- **Contrast & visual cues:** light and dark themes meet at least 4.5:1 contrast for text and 3:1 for control borders, `--on-green` keeps button labels readable on green surfaces in dark mode, and archived exercise cards use a dashed border rather than reduced opacity.
- **Touch, focus & zoom:** interactive targets are at least 44×44 px, `:focus-visible` outlines appear on keyboard focus, and form controls (`input`, `select`, `textarea`) use 16px text to prevent iOS Safari auto-zoom.
- **Screen readers & dialogs:** set-entry and set-edit forms are `<fieldset>`s with visually hidden `<legend>`s and visible input labels; exercise reorder controls use `role="group"` and saved templates use a semantic list; the sticky timer banner announces state changes only via a hidden `role="status"` region; and an in-app modal (`ConfirmDialog` / `useConfirm`) replaces `window.confirm` and `window.prompt` with focus trapping, `Escape` dismissal, initial focus on Cancel (or the prompt input), focus return, and a distinct destructive action style.

## Local development

1. Install Node.js LTS (npm is included).
2. Run `npm install` once.
3. Run `npm run dev` and open the local address printed by Vite.
4. Check changes with `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`. `npm run test:e2e` builds the production bundle, starts `vite preview` on port `4175` (ensure port `4175` is free first because `reuseExistingServer` reuses an already-running local server), and runs `e2e/*.e2e.ts` across `iphone` and `desktop` Playwright projects (using Microsoft Edge via `channel: 'msedge'` locally, while `.github/workflows/ci.yml` installs Chromium in CI; shared UI flow helpers live in `e2e/helpers.ts` and `e2e/uatHelpers.ts`). See [docs/TESTING.md](docs/TESTING.md) for test conventions, helper patterns, IndexedDB isolation, and accessible locators.
5. Run `npm run preview` to serve the production build locally for QA.
6. Run `node scripts/generate-icons.mjs` to regenerate the PNG icons from `scripts/icon-source.svg`. It needs Edge, Chrome, or Chromium; set `BROWSER_PATH` to override the browser location.

The development server is for local development only. Do not expose it to the internet or use it as production hosting.

## Deploy

GitHub Pages is configured for the public repository [`github.com/Bcsotty/StrongAtHome`](https://github.com/Bcsotty/StrongAtHome) with the Pages source set to **GitHub Actions** and target URL [`https://bcsotty.github.io/StrongAtHome/`](https://bcsotty.github.io/StrongAtHome/).

- Pushing to `master` triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which runs `npm run lint` and `npm test`, builds with `BASE_PATH=/StrongAtHome/` (`vite.config.ts` reads `BASE_PATH` for Vite, manifest, and Workbox paths), copies `dist/index.html` to `dist/404.html`, and deploys `dist/` to GitHub Pages.
- To build and preview the subpath configuration locally in PowerShell:

```powershell
$env:BASE_PATH='/StrongAtHome/'; npm run build
npx vite preview --base /StrongAtHome/
```

## Test on iPhone

Open the HTTPS deployment at [`https://bcsotty.github.io/StrongAtHome/`](https://bcsotty.github.io/StrongAtHome/) (or another static HTTPS host serving `dist/`) in Safari on iPhone, use Share → Add to Home Screen, launch the installed app, and verify it once online before testing offline. Do not deploy workout data, credentials, or a database; the site is static and contains only public app files. PWA install behavior can vary between iOS versions; verify the target device directly.

The app's records will be stored per-site in that iPhone browser profile. They will not automatically appear on a computer or another device. Settings → Backup & export provides **Download backup (JSON)** (restorable) and **Download workout history (CSV)** (for spreadsheets). On iPhone, the share sheet lets you Save to Files. Restore with **Choose backup file**. Make regular JSON backups; Settings shows a reminder when your last JSON backup is more than 7 days old. Clearing website data or losing the device can remove local records.

## Known limits

- Data is per device and browser; there is no sync.
- iOS may evict storage for sites not added to the Home Screen. Install the app and use **Keep data on this device** in Settings (shown when the browser supports it and persistence isn't already granted).
- The theme-color follows the in-app theme.
- Verified in headless Edge at 390×844 (light and dark), including dialog, timer, and automated UAT + visual-audit checks ([docs/UAT.md](docs/UAT.md)); the manual iPhone re-test of `UAT-1`…`UAT-5` and full real-device sign-off (Home Screen install, offline/airplane mode, share-sheet export, safe areas, and VoiceOver) remain open.
- Automated tests run with Vitest (`npm test`, `418` passed across `29` unit/component test files) and Playwright (`npm run test:e2e`, `105` passed / `17` iPhone-only desktop-skipped runs across `11` specs in `e2e/*.e2e.ts` + shared helpers in `e2e/helpers.ts` and `e2e/uatHelpers.ts`, run on `iphone` and `desktop` projects against `vite preview` on port `4175` using Edge locally and Chromium in `.github/workflows/ci.yml`).

### Security

- GitHub Actions workflows enforce least privilege: `.github/workflows/ci.yml` runs with `permissions: contents: read` and `persist-credentials: false`, and `.github/workflows/deploy.yml` grants `pages: write` and `id-token: write` only to the `deploy` job (`persist-credentials: false` on checkout). Pinning third-party Actions to commit SHAs is tracked in the [PLAN.md backlog](PLAN.md#future-enhancements-backlog).
- On-device validation and backup import enforce bounded inputs: template names ≤ `80` characters (legacy names up to `200` characters are truncated to `80` on backup import), folder names ≤ `60` characters, at most `50` exercises per template, `50` target sets per template exercise, and `20,000` total template target sets, no duplicate catalog exercise IDs per template, automatic folder `order` reindexing on overflow, and transaction-assigned workout exercise ordering.
- `npm audit` shows 4 moderate findings, all in dev/build tooling (`vite-plugin-pwa` → `workbox-build` → `glob`/`minimatch`). They are not shipped in the browser bundle and are accepted until Workbox updates; updating `eslint` and `typescript-eslint` resolved the other 8 findings.
- The app shares the `bcsotty.github.io` origin with the owner's other GitHub Pages site. Client storage is namespaced (`strong-at-home-` `localStorage` keys, `strong-at-home` IndexedDB database, and `strong-at-home` Workbox cache), but scripts on the same origin can technically read it. Because the owner controls every site on `bcsotty.github.io`, this is accepted.
