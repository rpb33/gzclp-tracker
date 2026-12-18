import { parseInventory, parseKg, PlateCalculator } from './plates.js'
import {
  deleteSession, finishWorkout, freshData, fullyLogged, incrementKeys, loadOrBase, makeExercise, pendingTargets, planRoutine,
  routines, saveIncrements, saveReset, type Data, type Routine, type SetEntry, type Status, type Tier,
} from './program.js'
import { applyBackup, makeBackup, openStorage, readBackup, type Storage } from './storage.js'
import { setupWakeLock } from './wake.js'
import { dateTime, formatDuration, historyView, html, kg, settingsView, targetFeedback, workoutView } from './views.js'
import { chartsView, dateRanges, sessionRanges, type ChartFilters } from './charts.js'

const main = document.querySelector<HTMLElement>('#main')!
const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
const notice = document.querySelector<HTMLElement>('#notice')!
const wakeStatus = document.querySelector<HTMLElement>('#wake')!
const today = document.querySelector<HTMLElement>('#today')!
today.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format()
const setWake = setupWakeLock(status => {
  wakeStatus.textContent = status
  wakeStatus.classList.toggle('awake', status === 'Screen awake')
})

let data: Data = freshData()
let store: Storage
let calculator: PlateCalculator
let selectedRoutine: Routine = 'A'
let filter: Routine | 'all' = 'all'
let tierFilter: Tier | 'all' = 'all'
const chartFilters: ChartFilters = { axis: 'session', dateRange: 'month', sessionRange: '5' }
let historyId: string | null = null
let overrides: Partial<Record<Tier, number>> = {}
const opened = new Set<Tier>(['T1'])
let dismissNotice = 0
let workoutTimer = 0
let dialogAction: ((form: HTMLFormElement) => void | Promise<void>) | undefined
let submitsPending = false

class ChangedWorkout extends Error {}

function tell(message: string): void {
  clearTimeout(dismissNotice)
  notice.textContent = message
  notice.hidden = false
  dismissNotice = window.setTimeout(() => { notice.hidden = true }, 6500)
}

function fail(error: unknown): void {
  tell(error instanceof Error ? error.message : 'The tracker could not save this change.')
}

function page(): 'workout' | 'history' | 'charts' | 'settings' {
  const hash = location.hash.slice(1)
  return hash === 'history' || hash === 'charts' || hash === 'settings' ? hash : 'workout'
}

function routine(): Routine {
  return data.active?.routine ?? selectedRoutine
}

function plan() {
  return data.active?.exercises ?? planRoutine(calculator, data, routine(), overrides)
}

function render(): void {
  clearInterval(workoutTimer)
  const current = page()
  document.querySelectorAll<HTMLElement>('[data-page]').forEach(link => {
    if (link.dataset.page === current) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })
  if (current === 'history') main.innerHTML = historyView(data, filter, tierFilter, historyId)
  else if (current === 'charts') main.innerHTML = chartsView(data.sessions, chartFilters)
  else if (current === 'settings') main.innerHTML = settingsView(data)
  else {
    main.innerHTML = workoutView(data, routine(), plan(), opened, overrides)
    const timer = main.querySelector<HTMLElement>('#workout-timer')
    if (timer && data.active) {
      const started = Date.parse(data.active.started)
      workoutTimer = window.setInterval(() => {
        timer.textContent = formatDuration(Date.now() - started, true)
      }, 1000)
    }
  }
}

async function update(mutate: (latest: Data) => void): Promise<void> {
  try {
    data = await store.update(mutate)
  } catch (error) {
    if (error instanceof ChangedWorkout) data = await store.read()
    throw error
  }
}

function openDialog(title: string, body: string, label: string, action: typeof dialogAction): void {
  if (dialog.open) dialog.close()
  dialog.innerHTML = `<form>
    <h2 id="dialog-title">${html(title)}</h2>
    ${body}
    <p class="dialog-error" role="alert" hidden></p>
    <div class="dialog-buttons">
      <button type="button" class="secondary" data-action="close-dialog">Cancel</button>
      <button type="submit" class="primary">${html(label)}</button>
    </div>
  </form>`
  dialogAction = action
  dialog.showModal()
}

function editTarget(tier: Tier): void {
  const id = routine()
  const activeId = data.active?.id
  const exercise = plan().find(item => item.tier === tier)!
  const reset = pendingTargets(data, id).includes(tier)
  const equipment = routines[id][tier].equipment
  const { name } = routines[id][tier]
  const hasEntries = activeId && exercise.sets.some(set => set.reps !== null || set.status !== null)
  const noun = equipment === 'dumbbells' ? 'Target kg per dumbbell' : 'Target kg'
  const initial = reset ? '' : kg(exercise.requested)
  openDialog(`Edit ${name} target`, `
    ${reset ? '<p>Set the new Stage 1 target.</p>' : ''}
    ${hasEntries ? '<p class="reset-note">Applying a new target clears every set logged for this exercise.</p>' : ''}
    <label class="dialog-field">${noun}<input name="target" type="number" inputmode="decimal" min="0" step="0.001" value="${initial}" required autofocus></label>
    <p class="load-feedback" aria-live="polite"></p>`, hasEntries ? 'Clear sets and apply' : 'Apply target', async form => {
    const requested = parseKg(String(new FormData(form).get('target')))
    if (requested === null) throw new Error('Enter a target weight first.')
    if (reset) {
      await update(latest => {
        if (latest.active?.id !== activeId || !pendingTargets(latest, id).includes(tier)) {
          throw new ChangedWorkout('This target has changed. Review the current workout.')
        }
        saveReset(latest, calculator, id, tier, requested)
      })
    } else if (activeId) {
      await update(latest => {
        const exerciseIndex = latest.active?.exercises.findIndex(item => item.tier === tier)
        if (latest.active?.id !== activeId || exerciseIndex === undefined || exerciseIndex < 0) {
          throw new ChangedWorkout('This workout has changed. Reopen the exercise to edit it.')
        }
        const current = latest.active.exercises[exerciseIndex]
        if (current.requested !== exercise.requested || (!hasEntries && current.sets.some(set => set.reps !== null || set.status !== null))) {
          throw new ChangedWorkout('This exercise has changed. Reopen its target to review it.')
        }
        latest.active.exercises[exerciseIndex] = makeExercise(calculator, id, tier, current.stage, requested)
      })
    } else {
      overrides[tier] = requested
    }
    opened.add(tier)
    dialog.close()
    render()
  })
  const input = dialog.querySelector<HTMLInputElement>('input')!
  const preview = dialog.querySelector<HTMLElement>('.load-feedback')!
  const submit = dialog.querySelector<HTMLButtonElement>('[type="submit"]')!
  const showLoad = () => {
    const requested = parseKg(input.value)
    const load = requested === null ? null : loadOrBase(calculator, equipment, requested)
    preview.innerHTML = targetFeedback(requested, equipment, load)
    submit.disabled = !load
  }
  input.addEventListener('input', showLoad)
  showLoad()
}

function start(): void {
  if (data.active) return
  const id = routine()
  const preview = plan()
  const pending = pendingTargets(data, id)
  openDialog(`Start GZCLP ${id}?`, '<p>Your start time and each set are saved on this device.</p>', 'Confirm start', async () => {
    await update(latest => {
      if (latest.active) throw new ChangedWorkout('A workout is already active.')
      const exercises = planRoutine(calculator, latest, id, overrides)
      const targets = pendingTargets(latest, id)
      if (JSON.stringify([exercises, targets]) !== JSON.stringify([preview, pending])) {
        throw new ChangedWorkout('This routine has changed. Review the updated plan before starting.')
      }
      latest.active = { id: crypto.randomUUID(), routine: id, started: new Date().toISOString(), exercises, pendingTargets: targets }
    })
    overrides = {}
    dialog.close()
    render()
  })
}

function updateProgress(): void {
  const progress = document.querySelector<HTMLProgressElement>('#session-progress')
  const label = document.querySelector<HTMLElement>('#progress-label')
  if (!data.active || !progress || !label) return
  const sets = data.active.exercises.flatMap(exercise => exercise.sets)
  progress.max = sets.length
  progress.value = sets.filter(fullyLogged).length
  label.textContent = `${progress.value} of ${progress.max} sets logged`
}

function finish(): void {
  const active = data.active
  if (!active) return
  if (active.pendingTargets?.length) return
  const missing = active.exercises.flatMap(exercise => exercise.sets).filter(set => !fullyLogged(set)).length
  if (missing) {
    tell(`Log actual reps and status for the remaining ${missing} ${missing === 1 ? 'set' : 'sets'}.`)
    const row = [...main.querySelectorAll<HTMLElement>('.set-row')].find(element => {
      const set = findSet(active.exercises, element)
      return set && !fullyLogged(set)
    })
    if (row) {
      row.closest('details')!.open = true
      row.querySelector<HTMLElement>('input:not([readonly]), button:not([disabled])')?.focus()
    }
    return
  }
  openDialog(`Finish GZCLP ${active.routine}?`, '<p>Save this session and calculate the next targets.</p>', 'Confirm finish', async () => {
    await update(latest => {
      if (latest.active?.id !== active.id) throw new ChangedWorkout('This workout has already ended.')
      finishWorkout(latest, calculator, active.id, new Date().toISOString())
    })
    selectedRoutine = active.routine
    dialog.close()
    render()
    tell('Workout saved.')
  })
}

function discardWorkout(): void {
  const id = data.active?.id
  if (!id) return
  openDialog('Discard workout?', '<p>Delete this active workout and all sets logged in it.</p>', 'Discard workout', async () => {
    await update(latest => {
      if (latest.active?.id !== id) throw new ChangedWorkout('This workout has already ended or changed.')
      latest.active = null
    })
    dialog.close()
    render()
    tell('Workout discarded.')
  })
}

function removeSession(id: string): void {
  const session = data.sessions.find(item => item.id === id)
  if (!session) return
  const time = dateTime.format(new Date(session.ended))
  openDialog('Delete workout?', `<p>Delete GZCLP ${session.routine} from ${html(time)}. Deleting the latest workout of a routine recalculates its progression.</p>`, 'Delete workout', async () => {
    await update(latest => deleteSession(latest, calculator, id))
    if (historyId === id) historyId = null
    dialog.close()
    render()
    tell('Workout deleted.')
  })
}

function factoryReset(): void {
  openDialog('Factory reset?', '<p>Delete every completed workout and clear saved progression for all routines.</p>', 'Clear workout history', async () => {
    await update(latest => {
      latest.sessions = []
      latest.progression = {}
    })
    selectedRoutine = data.active?.routine ?? 'A'
    overrides = {}
    historyId = null
    dialog.close()
    render()
    tell('Workout history cleared.')
  })
}

function findSet(exercises: Data['sessions'][number]['exercises'], row: HTMLElement): SetEntry | undefined {
  return exercises.find(exercise => exercise.tier === row.dataset.tier)?.sets.find(
    set => set.kind === row.dataset.kind && set.index === Number(row.dataset.index),
  )
}

const repsValue = (input: HTMLInputElement): number | null =>
  input.value !== '' && input.validity.valid && Number.isSafeInteger(input.valueAsNumber) ? input.valueAsNumber : null

async function changeSet(row: HTMLElement, reps: number | null, status?: Status): Promise<void> {
  const active = data.active
  const original = active && findSet(active.exercises, row)
  if (!active || !original) return
  await update(latest => {
    const set = latest.active && findSet(latest.active.exercises, row)
    if (latest.active?.id !== active.id || !set || set.ceiling !== original.ceiling
      || latest.active.pendingTargets?.some(tier => tier === row.dataset.tier)) {
      throw new ChangedWorkout('This set has changed. Review the current workout.')
    }
    set.reps = reps
    if (status) set.status = status
  })
  updateProgress()
}

function reflectSet(row: HTMLElement): void {
  const set = data.active && findSet(data.active.exercises, row)
  if (!set || !row.isConnected) return
  row.querySelector<HTMLInputElement>('[data-reps]')!.value = set.reps === null ? '' : String(set.reps)
  for (const button of row.querySelectorAll<HTMLElement>('[data-mark]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mark === set.status))
  }
}

async function mark(button: HTMLButtonElement): Promise<void> {
  const row = button.closest<HTMLElement>('.set-row')!
  const set = data.active && findSet(data.active.exercises, row)
  if (!set) return
  const input = row.querySelector<HTMLInputElement>('[data-reps]')!
  const status = button.dataset.mark as Status
  if (status === 'FAIL' && set.load) {
    const reps = repsValue(input)
    openDialog('Log failed set', `<label class="dialog-field">Actual reps
      <input name="actual" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1" inputmode="numeric" value="${reps ?? ''}" required autofocus>
    </label>`, 'Log FAIL', async form => {
      const value = repsValue(form.querySelector('input')!)
      if (value === null) throw new Error('Enter the actual number of reps, including zero.')
      await changeSet(row, value, status)
      reflectSet(row)
      dialog.close()
    })
    return
  }
  if (status === 'COMPLETE' && (input.value !== '' || input.validity.badInput) && repsValue(input) === null) {
    input.reportValidity()
    return
  }
  await changeSet(row, set.load ? repsValue(input) ?? set.prescribed : 0, status)
  reflectSet(row)
}

async function importFile(file: File): Promise<void> {
  const backup = readBackup(await file.text())
  const pending = Object.values(backup.progression).flatMap(next => Object.values(next)).filter(next => next.grams === null).length
  openDialog('Replace saved data?',
    `<p>This backup contains <strong>${backup.sessions.length} ${backup.sessions.length === 1 ? 'session' : 'sessions'}</strong> and ${pending} pending ${pending === 1 ? 'reset' : 'resets'}. Importing replaces the history, settings and progression on this device.</p>`,
    'Replace data', async () => {
      await update(latest => applyBackup(latest, backup))
      overrides = {}
      historyId = null
      setWake(data.settings.keepAwake)
      dialog.close()
      render()
      tell('Backup imported.')
    })
}

async function exportFile(): Promise<void> {
  const backup = makeBackup(await store.read())
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `gzclp-tracker-${backup.exportedAt.slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

async function click(event: MouseEvent): Promise<void> {
  const button = (event.target as Element).closest<HTMLButtonElement>('button')
  if (!button || button.disabled) return
  const { action, tier, routine: id } = button.dataset
  if (button.dataset.mark) await mark(button)
  if (action === 'routine' && selectedRoutine !== id) {
    selectedRoutine = id as Routine
    overrides = {}
    opened.clear()
    opened.add('T1')
    render()
    main.querySelector<HTMLButtonElement>(`[data-routine="${id}"]`)?.focus()
  }
  if (action === 'start') start()
  if (action === 'finish') finish()
  if (action === 'target') editTarget(tier as Tier)
  if (action === 'discard') discardWorkout()
  if (action === 'delete-session' && button.dataset.id) removeSession(button.dataset.id)
  if (action === 'factory-reset') factoryReset()
  if (action === 'close-dialog' && !submitsPending) dialog.close()
  if (action === 'history-detail' || action === 'history-back') {
    historyId = action === 'history-detail' ? button.dataset.id! : null
    render()
    main.focus()
    window.scrollTo(0, 0)
  }
  if (action === 'export') await exportFile()
  if (action === 'import' && !data.active) document.querySelector<HTMLInputElement>('#import-file')?.click()
}

async function change(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  if (input.id === 'history-filter' || input.id === 'tier-filter') {
    if (input.id === 'history-filter') filter = input.value as Routine | 'all'
    else tierFilter = input.value as Tier | 'all'
    render()
    document.getElementById(input.id)?.focus()
  } else if (input.name === 'chart-axis' || input.id === 'chart-range') {
    if (input.name === 'chart-axis') {
      chartFilters.axis = input.value === 'date' ? 'date' : 'session'
    } else if (chartFilters.axis === 'date') {
      const option = dateRanges.find(([value]) => value === input.value)
      if (option) chartFilters.dateRange = option[0]
    } else {
      const option = sessionRanges.find(([value]) => value === input.value)
      if (option) chartFilters.sessionRange = option[0]
    }
    render()
    document.getElementById(input.id)?.focus()
  } else if (input.id === 'keep-awake') {
    const checked = input.checked
    await update(latest => { latest.settings.keepAwake = checked })
    setWake(data.settings.keepAwake)
  } else if (input.id === 'import-file') {
    const file = input.files?.[0]
    input.value = ''
    if (file && !data.active) await importFile(file)
  }
}

async function submit(event: SubmitEvent): Promise<void> {
  const form = event.target as HTMLFormElement
  if (form.id === 'settings-form') {
    const values = new FormData(form)
    const increments = { ...data.settings.increments }
    for (const key of incrementKeys) {
      const value = parseKg(String(values.get(key)))
      if (value === null) throw new Error('Enter a valid increment in kilograms for each tier.')
      increments[key] = value
    }
    await update(latest => saveIncrements(latest, calculator, increments))
    tell('Increments saved. Upcoming targets recalculated.')
  } else if (dialog.contains(form) && dialogAction && !submitsPending) {
    const errorText = form.querySelector<HTMLElement>('.dialog-error')!
    errorText.hidden = true
    submitsPending = true
    for (const button of form.querySelectorAll('button')) button.disabled = true
    try {
      await dialogAction(form)
    } catch (error) {
      if (error instanceof ChangedWorkout) {
        dialog.close()
        render()
        throw error
      }
      errorText.textContent = error instanceof Error ? error.message : 'Could not save the change.'
      errorText.hidden = false
    } finally {
      submitsPending = false
      for (const button of form.querySelectorAll('button')) button.disabled = false
    }
  }
}

async function initialize(): Promise<void> {
  const [readyStore, response] = await Promise.all([openStorage(), fetch('./assets/plates.csv')])
  if (!response.ok) throw new Error('The plate inventory could not be loaded.')
  store = readyStore
  calculator = new PlateCalculator(parseInventory(await response.text()))
  data = await store.read()
  selectedRoutine = data.active?.routine ?? data.sessions.at(-1)?.routine ?? 'A'
  setWake(data.settings.keepAwake)
  render()

  document.addEventListener('click', event => void click(event).catch(fail))
  document.addEventListener('change', event => void change(event).catch(fail))
  document.addEventListener('submit', event => {
    event.preventDefault()
    void submit(event).catch(fail)
  })
  main.addEventListener('input', event => {
    const input = event.target as HTMLInputElement
    if (!input.matches('[data-reps]') || input.readOnly) return
    void changeSet(input.closest('.set-row')!, repsValue(input)).catch(fail)
  })
  main.addEventListener('toggle', event => {
    const details = event.target as HTMLDetailsElement
    const tier = details.dataset.exercise as Tier | undefined
    if (!tier || !details.isConnected || page() !== 'workout') return
    if (details.open) opened.add(tier)
    else opened.delete(tier)
  }, true)
  addEventListener('hashchange', () => {
    if (location.hash === '#main') return
    if (page() === 'history') historyId = null
    render()
    main.focus()
    window.scrollTo(0, 0)
  })
  dialog.addEventListener('cancel', event => { if (submitsPending) event.preventDefault() })
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(() => tell('Offline setup could not complete. Reload while online to retry.'))
  }
}

void initialize().catch(error => {
  main.innerHTML = `<div class="empty"><h1>Tracker unavailable</h1><p>${html(error instanceof Error ? error.message : String(error))}</p><p>Reload the app to try again.</p></div>`
})
