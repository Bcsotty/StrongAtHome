# Strong at Home

An iPhone-first, local-first workout log. The responsive app, exercise catalog, IndexedDB foundation, workout templates, stopwatch/rest timers, workout logging, light/dark themes, workout history, settings, JSON/CSV backup, browser accessibility pass, Playwright e2e suite, and GitHub Pages deployment workflow are implemented. Initial iPhone testing of the live deployment surfaced five UAT items tracked in [docs/UAT.md](docs/UAT.md); remaining work is implementing Phase 7 UAT feedback and completing full iPhone/VoiceOver verification; see [PLAN.md](PLAN.md#status-and-next-steps-updated-2026-11-29).

## Technology

- React + TypeScript + Vite
- IndexedDB repositories are ready for on-device exercise, workout, exercise-in-workout, set, template, and preference records; there is no backend, account, sync, or network API.
- On first use, common bodyweight, dumbell, and barbell movements are added to the catalog without overwriting existing exercises. Equipment options are limited to Dumbell, Barbell, and Bodyweight.
- Starter body-part groups follow the directory taxonomy at [Muscle & Strength's exercise directory](https://www.muscleandstrength.com/exercises); the starter movements are brief names and category/equipment labels for the user's own log, not copied exercise instructions.
- Vite PWA plugin generates the web app manifest and service worker for an offline app shell.
- Active workouts and set changes are saved in IndexedDB as they are entered. Load adjustments are stored in kilograms; pound (`lb`) inputs round to 2 decimal places while leaving unchanged values at their exact stored kilograms. The light/dark theme preference is stored locally; use the moon/sun button in the header to switch themes.
- Save a logged workout as a template, then select it before starting a session. Templates retain ordered exercises, set targets, and rest prescriptions. Each exercise can use the saved default rest (0–3600 seconds, initially 90 seconds), and any set can override it; the countdown starts after a set is saved.
- Add each exercise once to a workout, then add all of its sets in that section. Running stopwatches and rest countdowns remain in a sticky timer bar above navigation as you move between screens; skip-rest and +15-second controls are available there too.
- Time-based exercises have a stopwatch. Completed workout history is summarized into descriptive bests and accumulated set/repetition/time totals; no training advice is inferred.

## Features

- **Home:** live stats (workouts, this week, day streak) and up to three recent sessions, with a link to back up in Settings.
- **History:** completed workouts newest first, with detail view, editing of name/notes and sets, atomic set deletion and renumbering, workout deletion, and per-exercise history.
- **Settings & defaults:** load unit (`kg` or `lb`), default rest (`0–3600` seconds, shared with the inline Workout logger control), light/dark theme, and backup/restore.
- **JSON backup/restore:** merge or replace, with an import preview and validation limits (file size, depth, record counts, text length, and numeric bounds; legacy backups with `defaultRestSeconds` up to `86,400` still import and clamp the stored preference to `3600`).
- **CSV export:** completed sets for viewing in spreadsheet software.

## Accessibility

- **Contrast & visual cues:** light and dark themes meet at least 4.5:1 contrast for text and 3:1 for control borders, `--on-green` keeps button labels readable on green surfaces in dark mode, and archived exercise cards use a dashed border rather than reduced opacity.
- **Touch, focus & zoom:** interactive targets are at least 44×44 px, `:focus-visible` outlines appear on keyboard focus, and form controls (`input`, `select`, `textarea`) use 16px text to prevent iOS Safari auto-zoom.
- **Screen readers & dialogs:** set-entry and set-edit forms are `<fieldset>`s with visually hidden `<legend>`s and visible input labels; exercise reorder controls use `role="group"` and saved templates use a semantic list; the sticky timer banner announces state changes only via a hidden `role="status"` region; and an in-app modal (`ConfirmDialog` / `useConfirm`) replaces `window.confirm` and `window.prompt` with focus trapping, `Escape` dismissal, initial focus on Cancel (or the prompt input), focus return, and a distinct destructive action style.

## Local development

1. Install Node.js LTS (npm is included).
2. Run `npm install` once.
3. Run `npm run dev` and open the local address printed by Vite.
4. Check changes with `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`. `npm run test:e2e` builds the production bundle, starts `vite preview` on port `4175`, and runs `e2e/*.e2e.ts` across `iphone` and `desktop` Playwright projects (using Microsoft Edge via `channel: 'msedge'` locally, while `.github/workflows/ci.yml` installs Chromium in CI; shared UI flow helpers live in `e2e/helpers.ts`). See [docs/TESTING.md](docs/TESTING.md) for test conventions, `e2e/helpers.ts` patterns, IndexedDB isolation, and accessible locators.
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
- Verified in headless Edge at 390×844 (light and dark), including dialog and timer checks, plus initial live-deployment UAT on a real iPhone ([docs/UAT.md](docs/UAT.md)); full iPhone sign-off (Home Screen install, offline/airplane mode, share-sheet export, safe areas, and VoiceOver) remains open pending the Phase 7 re-test.
- Automated tests run with Vitest (`npm test`, 16 unit/component files) and Playwright (`npm run test:e2e`, 5 specs in `e2e/*.e2e.ts` + shared helpers in `e2e/helpers.ts`, run on `iphone` and `desktop` projects against `vite preview` on port `4175` using Edge locally and Chromium in `.github/workflows/ci.yml`).

### Security

- `npm audit` shows 4 moderate findings, all in dev/build tooling (`vite-plugin-pwa` → `workbox-build` → `glob`/`minimatch`). They are not shipped in the browser bundle and are accepted until Workbox updates; updating `eslint` and `typescript-eslint` resolved the other 8 findings.
- The app shares the `bcsotty.github.io` origin with the owner's other GitHub Pages site. Client storage is namespaced (`strong-at-home-` `localStorage` keys, `strong-at-home` IndexedDB database, and `strong-at-home` Workbox cache), but scripts on the same origin can technically read it. Because the owner controls every site on `bcsotty.github.io`, this is accepted.
