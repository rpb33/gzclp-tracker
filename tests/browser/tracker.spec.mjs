import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseInventory, PlateCalculator } from '../../dist/gzclp-tracker/modules/plates.js'
import { finishWorkout as saveCompletedWorkout, freshData, planRoutine } from '../../dist/gzclp-tracker/modules/program.js'
import { makeBackup } from '../../dist/gzclp-tracker/modules/storage.js'
import { kg } from '../../dist/gzclp-tracker/modules/views.js'

const csv = await readFile(new URL('../../dist/gzclp-tracker/assets/plates.csv', import.meta.url), 'utf8')
const calculator = new PlateCalculator(parseInventory(csv))
const barLoad = ceiling => calculator.resolve('barbell', ceiling)
const loadLabel = ceiling => `${kg(barLoad(ceiling).grams)} kg`

test('workout charts switch axes and apply each range to the completed workout history', async ({ page }) => {
  const now = new Date(2026, 7, 31, 12)
  const dates = [[2, 27], [2, 28], [4, 20], [5, 30], [5, 31], [6, 20], [7, 30], [7, 31], [8, 20], [8, 23], [8, 24], [8, 30]]
  const data = freshData()
  for (const [index, [month, day]] of dates.entries()) {
    const ended = new Date(2026, month - 1, day, 12)
    const routine = index % 2 === 0 ? 'A' : 'C'
    const exercises = planRoutine(calculator, data, routine)
    for (const set of exercises.flatMap(exercise => exercise.sets)) {
      set.status = 'COMPLETE'
      set.reps = set.prescribed
    }
    const id = String(index + 1)
    data.active = { id, routine, exercises, started: new Date(ended.getTime() - 60_000).toISOString() }
    saveCompletedWorkout(data, calculator, id, ended.toISOString())
  }

  await page.clock.setFixedTime(now)
  await page.goto('./#settings')
  await page.locator('#import-file').setInputFiles({
    name: 'chart-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(makeBackup(data))),
  })
  await page.getByRole('button', { name: 'Replace data' }).click()
  await expect(page.getByText('Backup imported.')).toBeVisible()
  await page.getByRole('link', { name: 'Charts' }).click()
  const sessionMode = page.getByRole('radio', { name: 'Session number' })
  const calendarMode = page.getByRole('radio', { name: 'Calendar date' })
  const range = page.getByRole('combobox', { name: 'Range' })
  const squat = page.locator('.chart-card').filter({ has: page.getByRole('heading', { name: 'Squat' }) })
  const squatPoints = squat.getByRole('img')
  const pulldown = page.locator('.chart-card').filter({ has: page.getByRole('heading', { name: 'Lat pulldown' }) })

  await expect(sessionMode).toBeChecked()
  await expect(range).toHaveValue('5')
  await expect(range.locator('option')).toHaveText(['Last 5 sessions', 'Last 10 sessions', 'All'])
  await expect(squat.getByRole('group', { name: 'Squat weight by session number' })).toBeVisible()
  await expect(squatPoints).toHaveCount(5)
  await expect(squatPoints.first()).toHaveAccessibleName(/^Session 8 ·/)
  await expect(pulldown.getByRole('img')).toHaveCount(2)
  await range.selectOption('10')
  await expect(squatPoints).toHaveCount(10)
  await range.selectOption('all')
  await expect(squatPoints).toHaveCount(12)

  await page.locator('.chart-axis-options').getByText('Calendar date').click()
  await expect(calendarMode).toBeChecked()
  await expect(range).toHaveValue('month')
  await expect(range.locator('option')).toHaveText(['Last week', 'Last month', 'Last three months', 'Last 6 months', 'All'])
  await expect(squat.getByRole('group', { name: 'Squat weight by calendar date' })).toBeVisible()
  await expect(squatPoints).toHaveCount(5)
  await expect(squatPoints.first()).toHaveAccessibleName(/^Session 8 ·/)
  for (const [selection, count] of [['week', 2], ['three-months', 8], ['six-months', 11], ['all', 12]]) {
    await range.selectOption(selection)
    await expect(squatPoints).toHaveCount(count)
  }
  await range.selectOption('week')
  await page.locator('.chart-axis-options').getByText('Session number').click()
  await expect(range).toHaveValue('all')
  await page.locator('.chart-axis-options').getByText('Calendar date').click()
  await expect(range).toHaveValue('week')
})

async function chooseRoutine(page, routine) {
  await page.getByRole('button', { name: `GZCLP ${routine}`, exact: true }).click()
}

async function startWorkout(page) {
  await page.getByRole('button', { name: 'Start workout' }).click()
  await page.getByRole('button', { name: 'Confirm start' }).click()
  await expect(page.getByRole('heading', { name: 'Log sets' })).toBeVisible()
}

async function openAll(page) {
  for (const card of await page.locator('details.exercise').all()) {
    if (await card.getAttribute('open') === null) {
      await card.locator('summary').click()
    }
  }
}

async function logSets(page, failTier) {
  await openAll(page)
  for (const row of await page.locator('.set-row').all()) {
    const complete = row.locator('[data-mark="COMPLETE"]')
    const fail = row.locator('[data-mark="FAIL"]')
    if (await row.getAttribute('data-tier') === failTier
      && await row.getAttribute('data-kind') === 'work' && await row.getAttribute('data-index') === '0') {
      await fail.click()
      await page.getByRole('dialog').getByLabel('Actual reps').fill('1')
      await page.getByRole('button', { name: 'Log FAIL' }).click()
    } else {
      await complete.click()
    }
  }
  await expect.poll(() => page.locator('.set-row button[aria-pressed="true"]').count()).toBe(await page.locator('.set-row').count())
}

async function finishWorkout(page) {
  await page.getByRole('button', { name: 'Finish workout' }).click()
  await page.getByRole('button', { name: 'Confirm finish' }).click()
  await expect(page.getByText('Workout saved.', { exact: true })).toBeVisible()
}

test('elapsed time survives reload and history shows the recorded times and duration', async ({ page }) => {
  const times = await page.evaluate(() => {
    const start = new Date(2026, 7, 31, 23, 45)
    const end = new Date(start.getTime() + 3_723_000)
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
    return { start: start.toISOString(), end: end.toISOString(), startDate: date.format(start), endDate: date.format(end) }
  })
  await page.clock.setFixedTime(new Date(times.start))
  await page.goto('./')
  await startWorkout(page)
  const timer = page.getByRole('timer', { name: 'Elapsed workout time' })
  await expect(timer).toHaveText('00:00:00')
  await page.clock.setFixedTime(new Date(times.end))
  await expect(timer).toHaveText('01:02:03')
  await page.reload()
  await expect(timer).toHaveText('01:02:03')
  await logSets(page)
  await finishWorkout(page)
  await expect(timer).toHaveCount(0)

  await page.getByRole('link', { name: 'History' }).click()
  const timing = page.locator('.history-timing')
  await expect(timing.locator('> time')).toHaveText(times.startDate)
  await expect(timing).toContainText('Start 23:45')
  await expect(timing).toContainText(`End 00:47 (${times.endDate})`)
  await expect(timing).toContainText('Duration 01:02')
  await page.getByRole('button', { name: /^GZCLP A / }).click()
  await expect(timing).toContainText('Duration 01:02')
  await expect(timing.locator('time').last()).toHaveAttribute('datetime', times.end)

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('spinbutton', { name: /T1 lower body/ }).fill('10')
  await page.getByRole('button', { name: 'Save increments' }).click()
  await expect(page.getByText('Increments saved. Upcoming targets recalculated.')).toBeVisible()
  await page.getByRole('link', { name: 'Workout' }).click()
  const nextSquat = loadLabel(barLoad(54000).grams + 10000)
  await expect(page.locator('details[data-exercise="T1"] summary')).toContainText(nextSquat)
  await page.reload()
  await expect(page.locator('details[data-exercise="T1"] summary')).toContainText(nextSquat)
})

test('production assets are scoped and a workout can resume and finish offline', async ({ page, context }) => {
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Workout', exact: true })).toBeVisible()
  const assets = await page.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector('[rel="manifest"]').href)).json()
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
    const registration = await navigator.serviceWorker.getRegistration()
    const response = await Promise.all(manifest.icons.map(icon => fetch(icon.src)))
    return { scope: registration.scope, startUrl: new URL(manifest.start_url, location.href).pathname, icons: response.every(res => res.ok) }
  })
  expect(assets).toEqual({
    scope: 'http://127.0.0.1:4173/gzclp-tracker/', startUrl: '/gzclp-tracker/', icons: true,
  })
  await startWorkout(page)
  const first = page.getByRole('button', { name: 'COMPLETE T1 warm-up 1' })
  await page.getByRole('spinbutton', { name: 'Actual reps for T1 warm-up 1' }).fill('9')
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await context.setOffline(true)
  await page.close()
  const offline = await context.newPage()
  await offline.goto('./')
  await expect(offline.getByRole('heading', { name: 'Log sets' })).toBeVisible()
  await expect(offline.getByRole('spinbutton', { name: 'Actual reps for T1 warm-up 1' })).toHaveValue('9')
  await expect(offline.getByRole('button', { name: 'COMPLETE T1 warm-up 1' })).toHaveAttribute('aria-pressed', 'true')
  await logSets(offline)
  await finishWorkout(offline)
  const next = loadLabel(barLoad(54000).grams + 4000)
  await expect(offline.locator('details[data-exercise="T1"] summary')).toContainText(next)
  await offline.getByRole('link', { name: 'History' }).click()
  await expect(offline.getByRole('row', { name: /T1 · Squat/ })).toContainText(loadLabel(54000))
  await offline.reload()
  await expect(offline.getByRole('row', { name: /T1 · Squat/ })).toBeVisible()
})

test('reset survives restart, and invalid import leaves the existing session intact', async ({ page }) => {
  await page.goto('./')
  await chooseRoutine(page, 'D')
  await startWorkout(page)
  await logSets(page, 'T2')
  await finishWorkout(page)
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('Set the new Stage 1 target before logging sets.')).toBeVisible()
  await page.reload()
  await startWorkout(page)
  await page.reload()
  const resetTier = page.locator('details[data-exercise="T2"]')
  await expect(resetTier.getByRole('button', { name: 'COMPLETE T2 work set 1' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Finish workout' })).toBeDisabled()
  await resetTier.getByRole('button', { name: 'Edit Target' }).click()
  const target = page.getByRole('spinbutton', { name: 'Target kg' })
  await target.fill('16.999')
  await expect(page.getByText(/17 kg minimum load/)).toBeVisible()
  await target.fill('27.5')
  await expect(page.locator('.load-feedback')).toContainText(`${loadLabel(27500)} achievable`)
  await page.getByRole('button', { name: 'Apply target' }).click()
  await expect(resetTier.locator('summary')).toContainText('Stage 1')
  await expect(resetTier.locator('summary')).toContainText(loadLabel(27500))
  await expect(resetTier.getByRole('button', { name: 'COMPLETE T2 work set 1' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Finish workout' })).toBeEnabled()
  await page.getByRole('button', { name: 'Discard Workout', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Discard workout' }).click()
  await page.getByRole('link', { name: 'Settings' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const download = await downloadPromise
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(backup.sessions).toHaveLength(1)
  const fileInput = page.locator('#import-file')
  const corrupted = structuredClone(backup)
  corrupted.sessions[0].exercises[2].sets[2].reps = -1
  await fileInput.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(corrupted)) })
  await expect(page.getByText(/Invalid backup field/)).toBeVisible()
  await page.getByRole('link', { name: 'History' }).click()
  await expect(page.getByRole('row', { name: /T2 · Overhead press/ })).toContainText(loadLabel(23000))
  await expect(page.getByRole('row', { name: /T2 · Overhead press/ })).toContainText('Stage 3')
  await page.getByRole('button', { name: /^GZCLP D / }).click()
  await expect(page.getByText(/1 rep · FAIL/)).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await fileInput.setInputFiles({ name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(page.getByRole('dialog')).toContainText('1 session')
  await page.getByRole('button', { name: 'Replace data' }).click()
  await expect(page.getByText('Backup imported.')).toBeVisible()
  await page.getByRole('link', { name: 'Workout' }).click()
  await expect(page.locator('details[data-exercise="T2"] summary')).toContainText(loadLabel(27500))
})

test('wake lock is released across a visibility race and regained on returning', async ({ page }) => {
  await page.addInitScript(() => {
    let visibility = 'visible'
    const requests = []
    Object.defineProperty(document, 'visibilityState', { get: () => visibility })
    function lock() {
      const sentinel = new EventTarget()
      sentinel.released = false
      sentinel.release = async () => {
        sentinel.released = true
        sentinel.dispatchEvent(new Event('release'))
      }
      return sentinel
    }
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: () => new Promise(resolve => {
        const sentinel = lock()
        requests.push({ sentinel, resolve: () => resolve(sentinel) })
      }) },
    })
    window.wakeTest = {
      requests,
      visibility: value => { visibility = value; document.dispatchEvent(new Event('visibilitychange')) },
    }
  })
  await page.goto('./')
  await expect.poll(() => page.evaluate(() => window.wakeTest.requests.length)).toBe(1)
  await page.evaluate(() => {
    window.wakeTest.visibility('hidden')
    window.wakeTest.requests[0].resolve()
  })
  await expect.poll(() => page.evaluate(() => window.wakeTest.requests[0].sentinel.released)).toBe(true)
  await page.evaluate(() => window.wakeTest.visibility('visible'))
  await expect.poll(() => page.evaluate(() => window.wakeTest.requests.length)).toBe(2)
  await page.evaluate(() => window.wakeTest.requests[1].resolve())
  await expect(page.locator('#wake')).toHaveText('Screen awake')
  await page.evaluate(() => window.wakeTest.requests[1].sentinel.release())
  await expect(page.locator('#wake')).toHaveText('Screen lock unavailable')
})

test('changing a logged target confirms clearing only the affected exercise', async ({ page }) => {
  await page.goto('./')
  await startWorkout(page)
  await openAll(page)
  await page.getByRole('button', { name: 'COMPLETE T1 work set 1' }).click()
  await page.getByRole('button', { name: 'COMPLETE T2 warm-up 1' }).click()
  const squat = page.locator('details[data-exercise="T1"]')
  await squat.getByRole('button', { name: 'Edit target' }).click()
  await expect(page.getByRole('dialog')).toContainText('clears every set logged for this exercise')
  const targetGrams = 24000
  await page.getByRole('spinbutton', { name: 'Target kg' }).fill(kg(targetGrams))
  await expect(page.locator('.load-feedback')).toContainText(`${loadLabel(targetGrams)} achievable`)
  await page.getByRole('button', { name: 'Clear sets and apply' }).click()
  await expect(squat.locator('summary')).toContainText(loadLabel(targetGrams))
  const warmup = squat.locator('.set-row[data-kind="warmup"][data-index="1"]')
  await expect(warmup).toContainText('17 kg')
  await expect(warmup.getByRole('button', { name: 'COMPLETE T1 warm-up 2' })).toBeEnabled()
  const plate = barLoad(targetGrams).plates[0]
  await expect(squat.locator(`.set-row[data-kind="work"] .plate.${plate.color}`).first()).toHaveText(`${kg(plate.grams)} kg`)
  await expect(page.getByRole('button', { name: 'COMPLETE T1 work set 1' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'COMPLETE T2 warm-up 1' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Finish workout' }).click()
  await expect(page.getByText(/Log actual reps and status for the remaining/)).toBeVisible()
})

test('charts combine tier results, and confirmed deletions update charts and history', async ({ page }) => {
  await page.goto('./')
  await startWorkout(page)
  await logSets(page, 'T2')
  await finishWorkout(page)
  await startWorkout(page)
  await logSets(page)
  await finishWorkout(page)
  await chooseRoutine(page, 'C')
  await page.locator('details[data-exercise="T1"]').getByRole('button', { name: 'Edit Target' }).click()
  await page.getByRole('spinbutton', { name: 'Target kg' }).fill('45')
  await page.getByRole('button', { name: 'Apply target' }).click()
  await startWorkout(page)
  await logSets(page)
  await finishWorkout(page)
  await page.getByRole('link', { name: 'Charts' }).click()
  const bench = page.locator('.chart-card').filter({ has: page.getByRole('heading', { name: 'Bench press' }) })
  await expect(bench.locator('.chart-latest [data-tier="T1"]')).toHaveText(`T1 latest${loadLabel(45000)}`)
  await expect(bench.locator('.chart-latest [data-tier="T2"]')).toHaveText(`T2 latest${loadLabel(30000)}`)
  await expect(bench.getByRole('img', { name: /T2 Stage 2.*FAIL/ })).toContainText('2')
  await expect(bench.getByRole('img', { name: /T1 Stage 1.*COMPLETE/ })).toContainText('1')
  await expect(bench.getByRole('img', { name: /T2 Stage 3.*COMPLETE/ })).toContainText('3')
  await expect(bench.locator('polyline.t2')).toHaveCSS('stroke-width', '2.5px')
  await page.getByRole('link', { name: 'History' }).click()
  await page.getByRole('button', { name: /Delete workout GZCLP C/ }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.history-card')).toHaveCount(3)
  await page.getByRole('button', { name: /Delete workout GZCLP C/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workout' }).click()
  await expect(page.locator('.history-card')).toHaveCount(2)
  await page.getByRole('link', { name: 'Charts' }).click()
  await expect(bench.getByRole('img', { name: /T1 Stage 1.*COMPLETE/ })).toHaveCount(0)
  await expect(bench.locator('.chart-latest [data-tier="T1"] dd')).toHaveText('—')
  await expect(bench.locator('.chart-latest [data-tier="T2"] dd')).toHaveText(loadLabel(30000))
  await expect(bench.getByRole('img', { name: /T2 Stage 2.*FAIL/ })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Factory reset' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Clear workout history' }).click()
  await expect(page.getByText('Workout history cleared.')).toBeVisible()
  await page.getByRole('link', { name: 'History' }).click()
  await expect(page.getByRole('heading', { name: 'No sessions yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Workout' }).click()
  await expect(page.locator('details[data-exercise="T2"] summary')).toContainText('Stage 2')
})
