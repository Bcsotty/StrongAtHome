# Strong at Home

An iPhone-first, local-first workout log. The responsive app, exercise catalog, IndexedDB foundation, workout templates, stopwatch/rest timers, workout logging, and light/dark themes are implemented; workout history browsing and export/import remain planned.

## Technology

- React + TypeScript + Vite
- IndexedDB repositories are ready for on-device exercise, workout, exercise-in-workout, set, and preference records; there is no backend, account, sync, or network API.
- On first use, common bodyweight, dumbell, and barbell movements are added to the catalog without overwriting existing exercises. Equipment options are limited to Dumbell, Barbell, and Bodyweight.
- Starter body-part groups follow the directory taxonomy at [Muscle & Strength's exercise directory](https://www.muscleandstrength.com/exercises); the starter movements are brief names and category/equipment labels for the user's own log, not copied exercise instructions.
- Vite PWA plugin generates the web app manifest and service worker for an offline app shell.
- Active workouts and set changes are saved in IndexedDB as they are entered. The light/dark theme preference is stored locally; use the moon/sun button in the header to switch themes.
- Save a logged workout as a template, then select it before starting a session. Templates retain ordered exercises, set targets, and rest prescriptions. Each exercise can use the saved default rest (initially 90 seconds), and any set can override it; the countdown starts after a set is saved.
- Add each exercise once to a workout, then add all of its sets in that section. Running stopwatches and rest countdowns remain in a sticky timer bar above navigation as you move between screens; skip-rest and +15-second controls are available there too.
- Time-based exercises have a stopwatch. Completed workout history is summarized into descriptive bests and accumulated set/repetition/time totals; no training advice is inferred.

## Local development

1. Install Node.js LTS (npm is included).
2. Run `npm install` once.
3. Run `npm run dev` and open the local address printed by Vite.
4. Check changes with `npm run lint`, `npm test`, and `npm run build`.

The development server is for local development only. Do not expose it to the internet or use it as production hosting.

## Test on iPhone

Deploy the production `dist/` output to static hosting that provides HTTPS. Do not deploy workout data, credentials, or a database; the site is static and contains only public app files. On iPhone, open the HTTPS URL in Safari, use Share → Add to Home Screen, launch the installed app, and verify it once online before testing offline. PWA install behavior can vary between iOS versions; verify the target device directly.

The app's records will be stored per-site in that iPhone browser profile. They will not automatically appear on a computer or another device. Later export features will provide CSV for viewing and JSON for backup/restore. Keep a separate backup because clearing website data or losing the device can remove local records.
