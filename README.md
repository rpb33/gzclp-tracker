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
3. To check offline operation, enable airplane mode and reopen the tracker. Workout, History, Charts, Settings, and JSON backups are available offline once the first online setup completes.

The tracker requests a screen wake lock while visible. Android can release or deny the lock, for example in power-saving mode. The header shows its status, and **Settings → Display** can turn the request off. [Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)

## Log and back up workouts

- Choose a routine, expand its exercises to preview sets, and confirm **Start workout**. The session timer shows hours, minutes, and seconds. Enter actual reps and mark each set ✓ COMPLETE or × FAIL. If a warm-up target falls below the bar weight, the tracker schedules the empty bar.
- **Finish workout** saves the session after confirmation. If a failed work set triggers a Stage 3 reset, use **Edit Target** on the affected tier to set its Stage 1 load. The tracker requires a new target before logging those sets or finishing the next workout.
- **Discard Workout** removes an active workout after confirmation. History shows the start date, start and end times, and duration of each completed workout. **Delete** removes a completed workout and updates the charts. Deleting the latest session of a routine recalculates progression using the newest remaining session and the current settings. **Settings → Factory reset** clears completed sessions and progression after confirmation.
- **Charts** plots work-set weight by exercise. It defaults to the last five completed workouts by session number. Switch to **Calendar date** for date ranges, starting with the last month. Line colors identify tiers. Green points indicate all work sets were complete, and red points indicate at least one failed work set. T1 and T2 points show the logged stage.
- Saving increments in **Settings** recalculates upcoming targets from each routine's latest completed workout. When the inventory cannot accommodate the configured increase, successful sessions repeat the current load.
- Use **Settings → Export JSON** to save a backup to Downloads. On the same or another Android device, use **Settings → Import JSON** to choose the file and confirm replacement. Finish any active workout before importing. Backups contain completed workouts, settings, progression, and unresolved resets. An active draft is saved on its current device. The app still imports version 1 backups, including older warm-ups without a logged load.
- Edit `src/web/assets/plates.csv` and rebuild to change the inventory. Quantities are individual plates. A 50 mm group consumes two plates, and a matched 30 mm group consumes four. Completed sessions preserve the loads and plates originally logged.
