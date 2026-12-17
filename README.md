# GZCLP Tracker

GZCLP Tracker is an Android-first PWA for logging the four GZCLP routines. It runs on GitHub Pages and stores workouts, settings and progression in IndexedDB on your device.

**Project URL** [rpb33.github.io/gzclp-tracker](https://rpb33.github.io/gzclp-tracker/)

## Run locally

With Node.js 22 or newer:

```sh
npm ci
npm run build
npm run preview
```

Open [the local Pages path](http://127.0.0.1:4173/gzclp-tracker/). The deployable files are in `dist/gzclp-tracker/`.

## Verify

```sh
npm test
npx playwright install chromium
npm run test:e2e
```

The unit tests cover the plate calculator, routine defaults, progression, resets and backup validation. Playwright checks the built app at its Pages path with Android Chrome device settings. It covers an offline relaunch and workout, reset recovery, invalid import, and screen wake lock behavior. An installed local Chromium can be selected with the `GZCLP_CHROME` environment variable.

## Publish with GitHub Pages

In the repository's **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. The workflow checks pull requests and pushed branches, and deploys from the default branch. You can also run **Check and deploy GitHub Pages** from the Actions tab with the default branch selected. [GitHub Pages publishing documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Install on Android

1. Open the project URL in Chrome while online and wait for the tracker to finish loading.
2. In Chrome's menu, select **Install app** or **Add to Home screen** and confirm. Launch the tracker from its home-screen icon.
3. To check offline operation, enable airplane mode and reopen the tracker. The Workout, History, Settings, and backup controls are available offline once the first online setup completes.

The tracker requests a screen wake lock while visible. Android can release or deny the lock, for example in power-saving mode. The header shows its status, and **Settings → Display** can turn the request off. [Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)

## Log and back up workouts

- Choose a routine, expand its exercises to preview sets, and confirm **Start workout**. Enter actual reps and mark each set ✓ COMPLETE or × FAIL. A warm-up marked **Not achievable** can be logged as FAIL with zero reps.
- **Finish workout** saves the session after confirmation. If a failed work set triggers a Stage 3 reset, choose a new target now or before the next workout of that routine.
- The sample inventory allows a minimum 5 kg change for barbells and machines, or 2.5 kg per dumbbell. Each default increment is smaller, so successful sessions repeat the current loads. Change increments in **Settings** or use **Edit target** in the workout.
- Use **Settings → Export JSON** to save a backup to Downloads. On the same or another Android device, use **Settings → Import JSON** to choose the file and confirm replacement. Finish any active workout before importing. Backups contain completed workouts, settings, progression, and unresolved resets. An active draft is saved on its current device.
- Edit `src/web/assets/plates.csv` and rebuild to change the inventory. Quantities are individual plates. A 50 mm group consumes two plates, and a matched 30 mm group consumes four. Completed sessions preserve the loads and plates originally logged.
