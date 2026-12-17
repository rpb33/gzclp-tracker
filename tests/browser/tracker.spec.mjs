import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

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
    if (await complete.isDisabled()) {
      await fail.click()
    } else if (await row.getAttribute('data-tier') === failTier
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
  await expect(offline.getByText(/Repeating 57 kg/)).toBeVisible()
  await offline.getByRole('link', { name: 'History' }).click()
  await expect(offline.getByRole('row', { name: /T1 · Squat/ })).toContainText('57 kg')
  await offline.reload()
  await expect(offline.getByRole('row', { name: /T1 · Squat/ })).toBeVisible()
})

test('reset survives restart, and invalid import leaves the existing session intact', async ({ page }) => {
  await page.goto('./')
  await chooseRoutine(page, 'D')
  await startWorkout(page)
  await logSets(page, 'T2')
  await finishWorkout(page)
  await expect(page.getByRole('dialog')).toContainText('Reset T2')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Start workout' }).click()
  await expect(page.getByRole('dialog')).toContainText('Reset T2')
  const target = page.getByRole('spinbutton', { name: 'Target kg' })
  await target.fill('16.999')
  await expect(page.getByText(/Not achievable. The equipment base/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save reset target' })).toBeDisabled()
  await target.fill('27.5')
  await expect(page.getByText(/27 kg achievable/)).toBeVisible()
  await page.getByRole('button', { name: 'Save reset target' }).click()
  await expect(page.locator('details[data-exercise="T2"] summary')).toContainText('Stage 1')
  await expect(page.locator('details[data-exercise="T2"] summary')).toContainText('27 kg')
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
  await expect(page.getByRole('row', { name: /T2 · Overhead press/ })).toContainText('22 kg')
  await page.getByRole('button', { name: /GZCLP D/ }).click()
  await expect(page.getByText(/1 rep · FAIL/)).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await fileInput.setInputFiles({ name: 'valid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(page.getByRole('dialog')).toContainText('1 session')
  await page.getByRole('button', { name: 'Replace data' }).click()
  await expect(page.getByText('Backup imported.')).toBeVisible()
  await page.getByRole('link', { name: 'Workout' }).click()
  await expect(page.locator('details[data-exercise="T2"] summary')).toContainText('27 kg')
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
  await page.getByRole('spinbutton', { name: 'Target kg' }).fill('36')
  await expect(page.getByText(/32 kg achievable/)).toBeVisible()
  await page.getByRole('button', { name: 'Clear sets and apply' }).click()
  await expect(squat.locator('summary')).toContainText('32 kg')
  await expect(squat.getByText('16 kg ceiling', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'COMPLETE T1 work set 1' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'COMPLETE T2 warm-up 1' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Finish workout' }).click()
  await expect(page.getByText(/Log actual reps and status for the remaining/)).toBeVisible()
})
