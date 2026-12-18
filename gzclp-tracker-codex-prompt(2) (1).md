# Codex prompt for GZCLP Tracker

Build a complete, installable Android-first Progressive Web App called **GZCLP Tracker** for the GitHub repository `rpb33/gzclp-tracker`. The GitHub Pages project URL is **https://rpb33.github.io/gzclp-tracker/**. Implement the app, automated tests, GitHub Actions workflow, and setup instructions in the repository. Use a static frontend with TypeScript if starting from scratch. Keep the app fully usable without an account or backend.

## Android, design, and deployment

- Take inspiration from Strong’s quick, one-handed workout logging. Use a visually distinct interface with original styling, compact set rows, large touch targets, and clear Workout, History, and Settings navigation.
- Include a web app manifest, app icons including a maskable icon, and a service worker. The installed app and all core features must run offline after the first successful online load. Serve the manifest, icons, service worker, assets, and navigation under `/gzclp-tracker/`. Verify reloads and offline launches at that path.
- Request a screen wake lock while the app is visible, including outside an active workout. Listen for lock release, reacquire on return to the foreground, and handle a request that resolves after the app becomes hidden. Show a compact status when the browser or OS cannot honor the request and keep logging usable. Test on Android Chrome or an installed Android PWA if a device is available. Use the [Screen Wake Lock API documentation](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API).
- Configure GitHub Actions to install dependencies, run tests, build, and deploy the static artifact to GitHub Pages on pushes to the default branch and on manual dispatch. Run checks on pull requests and deploy from the default branch only. Document the Pages source setting and the Android installation steps. Follow the [GitHub Pages publishing workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Routines, equipment, and first-use defaults

The following stage and weight entries apply the first time there is no completed session for that specific routine. Initial weights are requested targets and must go through the same calculator as progression targets. Barbell and machine values are total kilograms. Dumbbell values are kilograms **per dumbbell**, and each dumbbell weighs 2 kg before plates.

| Routine | Tier | Exercise | Exercise type | Plates | Equipment base | Initial stage | Initial target |
|---|---|---|---|---|---|---|---|
| GZCLP A | T1 | Squat | Lower | 50 mm | 17 kg barbell | 1 | 57 kg |
| GZCLP A | T2 | Bench press | Upper | 50 mm | 17 kg barbell | 2 | 36 kg |
| GZCLP A | T3 | Lat pulldown | Pulling | 50 mm | 0 kg machine base | — | 30 kg |
| GZCLP B | T1 | Overhead press | Upper | 50 mm | 17 kg barbell | 2 | 27.5 kg |
| GZCLP B | T2 | Deadlift | Lower | 50 mm | 17 kg barbell | 1 | 42 kg |
| GZCLP B | T3 | Bicep curl | Pulling | 30 mm | 2 kg per dumbbell | — | 8 kg each |
| GZCLP C | T1 | Bench press | Upper | 50 mm | 17 kg barbell | 1 | 36 kg |
| GZCLP C | T2 | Squat | Lower | 50 mm | 17 kg barbell | 1 | 36 kg |
| GZCLP C | T3 | Chest fly | Pulling | 30 mm | 2 kg per dumbbell | — | 7 kg each |
| GZCLP D | T1 | Deadlift | Lower | 50 mm | 17 kg barbell | 1 | 54 kg |
| GZCLP D | T2 | Overhead press | Upper | 50 mm | 17 kg barbell | 3 | 22 kg |
| GZCLP D | T3 | Seated row | Pulling | 50 mm | 0 kg machine base | — | 35 kg |

Keep progression independent for every routine and tier, including exercises that appear in multiple routines. Use the specified T3 exercise types as written. Assume the two 50 mm machines use paired loading with a 0 kg equipment base.

## Workout logging

- Let the user pick a routine and preview its stages, target loads, warm-ups, and previous results. Ask for confirmation before starting. Record the start date and time on confirmation and display it in local time. Persist one active workout draft on the phone and restore it after reload, app closure, or an offline launch.
- Each set row shows its prescribed reps, achievable load, compact plate breakdown, actual reps input, and a status control. A set begins unmarked. The user explicitly chooses **COMPLETE** (green checkmark) or **FAIL** (red X), and can correct the choice before finishing. Use text or accessible labels in addition to color. Allow actual reps to differ from prescribed reps and to be zero. Prefill prescribed reps when marking COMPLETE if actual reps are blank. Ask for actual reps when marking FAIL. Use the user’s selected status for progression.
- Show previous load, actual reps, and status inline from the last completed session of the same routine. Match by tier, warm-up or work set, and index within that category. Leave the previous value blank for newly added sets. After a reset, show only the previous work rows that fit the Stage 1 prescription for that tier. Preserve the full prior session in History.
- Prepopulate target weights from the routine’s progression. Allow manual target edits and immediately recalculate the achievable work load, all affected warm-ups, and plate displays. Allow edits while that exercise is still unlogged. Once the user starts logging an exercise, ask them to clear its logged sets before applying a new target so their recorded loads remain accurate.
- Ask for confirmation before finishing. Require all warm-up and work sets to have a status and actual reps. Record the end date and time on confirmation. Save the completed session and its next-session progression together, once, even if an app restart or duplicate tap occurs. Store both timestamps in an unambiguous format such as ISO 8601 UTC.

## Work sets and progression

| Tier | Stage 1 | Stage 2 | Stage 3 |
|---|---|---|---|
| T1 | 4 sets × 4 reps | 5 sets × 3 reps | 6 sets × 2 reps |
| T2 | 3 sets × 10 reps | 3 sets × 8 reps | 3 sets × 6 reps |
| T3 | 10, 10, 15 reps | — | — |

Log statuses for warm-ups and work sets. Use work-set statuses only for progression and for the History summary counts. Provide an editable Settings screen with the following default success increments. Persist the configuration on the phone as local JSON data.

| Tier and exercise type | Default increment |
|---|---|
| T1 lower | +4 kg |
| T1 upper | +2 kg |
| T2 lower | +2 kg |
| T2 upper | +1 kg |
| T3 pulling | +1 kg total for machines or +1 kg per dumbbell for dumbbell exercises |

- **All work sets COMPLETE.** Keep the current stage. Add the configured increment to the actual achievable work weight logged for that exercise and resolve the result through the plate calculator. Use the resolved load as the next target. Use this same rule for T3.
- **Any work set FAIL.** For T1 and T2 in Stages 1 and 2, advance that tier one stage and keep its logged work weight. For T3, repeat the logged work weight.
- **Any T1 or T2 work set FAIL in Stage 3.** Reset that tier to Stage 1 for the next session of this routine. Prompt for a new target immediately after the workout is finished and show the achievable load before saving it. If the prompt is dismissed or interrupted, persist the pending reset and require its target before the next workout of that routine starts. Handle T1 and T2 independently if both reset together.
- Apply the plate ceiling strictly on every progression attempt. If an increment cannot reach the next available load, repeat the current weight and explain it in the preview. Base each later increase on the weight actually logged, with no carry-over of unused increments. With the sample inventory, the smallest 50 mm paired addition is 5 kg and the smallest 30 mm matched addition is 2.5 kg per dumbbell. The default increments therefore cannot increase loads with this inventory. Settings and manual target edits must remain available.

## Four warm-ups for T1 and T2

Calculate the percentage targets from the resolved, fully loaded work weight, including the 17 kg bar. Calculate each warm-up independently with the same inventory.

| Warm-up | Load ceiling | Prescribed reps |
|---|---|---|
| 1 | 17 kg | 10 |
| 2 | 50% | 5 |
| 3 | 70% | 3 |
| 4 | 90% | 2 |

Always display all four warm-up rows. If the percentage ceiling is below the bare bar, show **Not achievable** and keep the row available for logging as FAIL with zero reps. Never prescribe a heavier warm-up to fill that row. Provide a clear invalid target state for a manually requested work load below the equipment base and require correction before logging that exercise. T3 has no warm-up rows.

## Static inventory and exact plate calculator

Put this inventory in a single CSV file in the repository. The quantity is the total number of individual physical plates in that row.

```csv
weightKg,diameterMm,color,quantity
25,50,red,2
20,50,blue,2
15,50,yellow,2
10,50,green,4
5,50,grey,4
2.5,50,black,4
5,30,red,4
2.5,30,blue,4
1.25,30,green,8
```

- Treat the CSV as code-only configuration. Validate the header and every row with actionable line-numbered developer errors. Require positive plate weights representable in whole grams, diameters of 30 or 50, colors from red, green, blue, yellow, grey, and black, and nonnegative integer quantities. Retain distinct weight-and-color entries so equal weights with different colors can appear in one inventory.
- Use only plates of the exercise’s diameter. Use one identical plate on each side for each 50 mm pair, consuming two plates total and adding both to the recorded load. Use one identical plate on each side of both dumbbells for each matched 30 mm group, consuming four plates total and adding two plate weights to the recorded load per dumbbell. Respect the number of available plates in each inventory entry.
- Use integer grams and integer percentage arithmetic. For each requested work weight or warm-up ceiling, find the highest achievable loaded weight at or below that ceiling using exact bounded knapsack or equivalent bounded search. For ties, minimize the number of physical plates, then prefer the combination with more of the heavier plates when compared in descending weight order, then prefer earlier inventory rows. Keep normal home-gym inventories responsive. Reuse the full inventory for each independent set calculation.
- Return **Not achievable** if the base load exceeds the ceiling. Return an empty bar, unloaded machine, or unloaded dumbbell pair when the base is the optimal valid result. Display the resolved weight and a compact loading breakdown showing quantities, weight, and color per side, with explicit per-dumbbell labeling for 30 mm loads. When a target rounds down, make the resolved work load clear.
- As a sanity check, 36 kg on the 17 kg bar resolves to 32 kg with this inventory. An 8 kg per-dumbbell request resolves to 7 kg each. The 50% warm-up for a 32 kg work load has a 16 kg ceiling and is **Not achievable**.

## On-device data, backup, and history

- Use durable browser storage such as IndexedDB for completed sessions, settings, progression and pending resets, and the active draft. Persist changes as the user logs sets. Keep all workout data on the phone. Deploy only the static app to GitHub Pages.
- Each completed session records its routine, start and end timestamps, tier and stage, prescribed targets, actual loaded weights, prescribed and actual reps, COMPLETE or FAIL per set, and the plate configurations used. Treat completed sessions as snapshots so settings or inventory changes preserve the historical record.
- Provide **Export JSON** from Settings to download a versioned backup file to the phone. Include history, settings, and the progression state needed to restore the same next-session targets and pending resets. Provide **Import JSON** using the Android file picker. Validate the entire backup, show a summary, confirm replacement, and atomically replace the existing history, settings, and associated progression state. Reject malformed or unsupported backups without losing current data. Prevent import during an active workout to preserve the draft.
- Provide a historical view by routine, tier, and exercise. Plot or tabulate each recorded session by date, with the actual work target and counts of COMPLETE and FAIL work sets. Clearly label units and provide accessible session details. Provide a chronological session browser with filters for All, GZCLP A, B, C, and D. Open a session to show both timestamps and every recorded warm-up and work set.

## Verification and delivery

Add focused automated tests for seed stages and weights across all four routines, rounding, progression and reset behavior, per-routine isolation, resets across app restarts, inline history after resets, and backup round trips and invalid import atomicity. Test exact plate optimization with a case where greedy choice loses, both loading symmetries, equal-weight plates in multiple colors, quantity limits, tie-breaks, integer rounding, and ceilings at or below the equipment base.

Verify the production build under the Pages path, the offline workout workflow, and resume after reload. Document local setup, testing, GitHub Pages publishing, where to edit the CSV, and how to install, export, and import on Android. Run the checks available in the environment and report results, the expected Pages URL, and any on-device or deployment steps that could not be verified.

