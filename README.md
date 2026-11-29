# Strong at Home

An iPhone-first, local-first workout log. The responsive app, exercise catalog, IndexedDB foundation, workout templates, stopwatch/rest timers, workout logging, light/dark themes, workout history, settings, and JSON/CSV backup are implemented. Remaining work is accessibility polish and real-device verification; see [PLAN.md](PLAN.md#status-and-next-steps-paused-2026-11-29).

## Technology

- React + TypeScript + Vite
- IndexedDB repositories are ready for on-device exercise, workout, exercise-in-workout, set, template, and preference records; there is no backend, account, sync, or network API.
- On first use, common bodyweight, dumbell, and barbell movements are added to the catalog without overwriting existing exercises. Equipment options are limited to Dumbell, Barbell, and Bodyweight.
- Starter body-part groups follow the directory taxonomy at [Muscle & Strength's exercise directory](https://www.muscleandstrength.com/exercises); the starter movements are brief names and category/equipment labels for the user's own log, not copied exercise instructions.
- Vite PWA plugin generates the web app manifest and service worker for an offline app shell.
- Active workouts and set changes are saved in IndexedDB as they are entered. The light/dark theme preference is stored locally; use the moon/sun button in the header to switch themes.
- Save a logged workout as a template, then select it before starting a session. Templates retain ordered exercises, set targets, and rest prescriptions. Each exercise can use the saved default rest (initially 90 seconds), and any set can override it; the countdown starts after a set is saved.
- Add each exercise once to a workout, then add all of its sets in that section. Running stopwatches and rest countdowns remain in a sticky timer bar above navigation as you move between screens; skip-rest and +15-second controls are available there too.
- Time-based exercises have a stopwatch. Completed workout history is summarized into descriptive bests and accumulated set/repetition/time totals; no training advice is inferred.

## Features

- **Home:** live stats (workouts, this week, day streak) and up to three recent sessions, with a link to back up in Settings.
- **History:** completed workouts newest first, with detail view, editing of name/notes and sets, workout deletion, and per-exercise history.
- **Settings:** load unit, default rest (0–3600 seconds), light/dark theme, and backup/restore.
- **JSON backup/restore:** merge or replace, with an import preview and validation limits (file size, depth, record counts, text length, and numeric bounds).
- **CSV export:** completed sets for viewing in spreadsheet software.

## Local development

1. Install Node.js LTS (npm is included).
2. Run `npm install` once.
3. Run `npm run dev` and open the local address printed by Vite.
4. Check changes with `npm run lint`, `npm test`, and `npm run build`.
5. Run `npm run preview` to serve the production build locally for QA.
6. Run `node scripts/generate-icons.mjs` to regenerate the PNG icons from `scripts/icon-source.svg`. It needs Edge, Chrome, or Chromium; set `BROWSER_PATH` to override the browser location.

The development server is for local development only. Do not expose it to the internet or use it as production hosting.

## Test on iPhone

Deploy the production `dist/` output to static hosting that provides HTTPS. Do not deploy workout data, credentials, or a database; the site is static and contains only public app files. On iPhone, open the HTTPS URL in Safari, use Share → Add to Home Screen, launch the installed app, and verify it once online before testing offline. PWA install behavior can vary between iOS versions; verify the target device directly.

The app's records will be stored per-site in that iPhone browser profile. They will not automatically appear on a computer or another device. Settings → Backup & export provides **Download backup (JSON)** (restorable) and **Download workout history (CSV)** (for spreadsheets). On iPhone, the share sheet lets you Save to Files. Restore with **Choose backup file**. Make regular JSON backups; Settings shows a reminder when your last JSON backup is more than 7 days old. Clearing website data or losing the device can remove local records.

## Known limits

- Data is per device and browser; there is no sync.
- iOS may evict storage for sites not added to the Home Screen. Install the app and use **Keep data on this device** in Settings (shown when the browser supports it and persistence isn't already granted).
- The theme-color follows the in-app theme.
- Not yet verified on a real iPhone.
