import { type Equipment, type Loading } from './plates.js'
import {
  fullyLogged, incrementKeys, incrementLabels, lastSession, pendingTargets, previousSet, routineIds, workSets,
  type Data, type Exercise, type Routine, type Session, type SetEntry, type Tier,
} from './program.js'

export const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const clockTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function formatDuration(milliseconds: number, withSeconds = false): string {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000)
  const hours = String(Math.floor(seconds / 3600)).padStart(2, '0')
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
  return withSeconds ? `${hours}:${minutes}:${String(seconds % 60).padStart(2, '0')}` : `${hours}:${minutes}`
}

export function html(value: unknown): string {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

export const kg = (grams: number): string => (grams / 1000).toFixed(3).replace(/\.?0+$/, '')
export const loadLabel = (grams: number, equipment: Equipment): string =>
  `${kg(grams)} kg${equipment === 'dumbbells' ? ' each' : ''}`

export function plates(load: Loading | null, equipment: Equipment): string {
  if (!load) return '<span class="plate-empty">No load recorded</span>'
  if (!load.plates.length) {
    const name = { barbell: 'Empty bar', machine: 'Unloaded machine', dumbbells: 'Unloaded dumbbell pair' }[equipment]
    return `<span class="plate-empty">${name}</span>`
  }
  const labels = load.plates.flatMap(plate => plate.perSide > 6
    ? `<span class="plate-count">${plate.perSide}× <span class="plate ${plate.color}">${kg(plate.grams)} kg</span></span>`
    : Array.from({ length: plate.perSide }, () => `<span class="plate ${plate.color}">${kg(plate.grams)} kg</span>`))
  return `<span class="plate-list">${labels.join('')} <small>per side${equipment === 'dumbbells' ? ' of each dumbbell' : ''}</small></span>`
}

function previousLabel(previous: SetEntry | undefined, equipment: Equipment): string {
  if (!previous) return ''
  const load = previous.load ? loadLabel(previous.load.grams, equipment) : 'No load recorded'
  const badge = previous.status === 'COMPLETE' ? 'complete' : 'fail'
  return `<span class="prior">Last <span>${load} · ${previous.reps} ${previous.reps === 1 ? 'rep' : 'reps'} · <span class="${badge}">${previous.status}</span></span></span>`
}

function setRow(set: SetEntry, exercise: Exercise, previous: SetEntry | undefined, mode: 'preview' | 'active' | 'history', pending: boolean): string {
  const { equipment, tier } = exercise
  const label = `${set.kind === 'warmup' ? 'Warm-up' : 'Work set'} ${set.index + 1}`
  const identity = `${tier} ${label.toLowerCase()}`
  const actual = mode === 'active' ? `
      <div class="set-controls">
        <label class="actual"><span>Reps</span><input type="number" inputmode="numeric" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1"
          aria-label="Actual reps for ${identity}" value="${set.reps ?? ''}" data-reps ${pending ? 'disabled' : ''}></label>
        <button type="button" class="mark complete" data-mark="COMPLETE" aria-label="COMPLETE ${identity}" aria-pressed="${set.status === 'COMPLETE'}" ${pending ? 'disabled' : ''}>✓</button>
        <button type="button" class="mark fail" data-mark="FAIL" aria-label="FAIL ${identity}" aria-pressed="${set.status === 'FAIL'}" ${pending ? 'disabled' : ''}>×</button>
      </div>` : mode === 'history'
    ? `<span class="result ${set.status === 'COMPLETE' ? 'complete' : 'fail'}">${set.reps} ${set.reps === 1 ? 'rep' : 'reps'} · ${set.status}</span>`
    : ''
  return `<li class="set-row" data-tier="${tier}" data-kind="${set.kind}" data-index="${set.index}">
    <div class="set-main">
      <span class="set-number ${set.kind === 'warmup' ? 'warmup-number' : ''}" aria-label="${label}">${set.kind === 'warmup' ? 'W' : ''}${set.index + 1}</span>
      <div class="set-load">
        <div class="set-value">${pending ? '' : `${set.load ? `<strong>${loadLabel(set.load.grams, equipment)}</strong>` : ''}${plates(set.load, equipment)}`}</div>
        <span class="prescribed">${set.prescribed} prescribed reps</span>
      </div>
      ${actual}
    </div>
    ${previousLabel(previous, equipment)}
  </li>`
}

function exerciseCard(exercise: Exercise, mode: 'preview' | 'active' | 'history', options: {
  previous?: Session; next?: Data['progression'][Routine]; open?: boolean; edited?: boolean; pending?: boolean
} = {}): string {
  const { previous, next, open = true, edited = false, pending = false } = options
  const { tier, stage, equipment, requested } = exercise
  const work = workSets(exercise)
  const load = work[0].load
  const step = next?.[tier]
  let reason = ''
  if (mode === 'preview' && !edited && step?.reason === 'ceiling' && step.grams !== null && step.attempted !== null) {
    reason = `Repeating ${loadLabel(step.grams, equipment)}. The ${kg(step.attempted - step.grams)} kg increase is too small for the available plates. Adjust the increment in Settings or edit the target.`
  }
  if (mode === 'preview' && !edited && step?.reason === 'inventory' && step.grams !== null) {
    reason = `The available plates limit the next target to ${loadLabel(step.grams, equipment)}.`
  }
  if (pending) reason = 'Set the new Stage 1 target before logging sets.'
  const rounded = load && load.grams !== requested ? `${loadLabel(requested, equipment)} requested` : ''
  const prescription = tier === 'T3' ? '10 / 10 / 15 reps' : `${work.length} × ${work[0].prescribed} reps`
  return `<details class="exercise" data-exercise="${tier}" ${open || pending ? 'open' : ''}>
    <summary>
      <span class="tier ${tier.toLowerCase()}">${tier}</span>
      <span class="exercise-title"><span>${exercise.name}</span><small>${stage ? `Stage ${stage} · ` : ''}${prescription}</small></span>
      <span class="exercise-weight">${pending ? '<small class="reset-status">Target required</small>' : `<strong>${load ? loadLabel(load.grams, equipment) : 'No load recorded'}</strong><small>${rounded || 'Work load'}</small>`}</span>
      <span class="chevron" aria-hidden="true">⌄</span>
    </summary>
    <div class="exercise-content">
      ${mode === 'history' ? '' : `<div class="exercise-actions">
        ${reason ? `<p id="target-note-${tier}">${reason}</p>` : ''}
        <button class="text-button" type="button" data-action="target" data-tier="${tier}" ${reason ? `aria-describedby="target-note-${tier}"` : ''}>Edit Target</button>
      </div>`}
      <ul class="sets">${exercise.sets.map((set, index) => `${index > 0 && exercise.sets[index - 1].kind !== set.kind ? '<li class="set-divider" aria-hidden="true">Work sets</li>' : index === 0 ? `<li class="set-divider" aria-hidden="true">${set.kind === 'warmup' ? 'Warm-ups' : 'Work sets'}</li>` : ''}${setRow(set, exercise, previousSet(previous, tier, set), mode, pending)}`).join('')}</ul>
    </div>
  </details>`
}

export function workoutView(data: Data, routine: Routine, exercises: Exercise[], opened: Set<Tier>, overrides: Partial<Record<Tier, number>>): string {
  const previous = lastSession(data, routine)
  const active = data.active
  const logged = active ? active.exercises.flatMap(exercise => exercise.sets).filter(fullyLogged).length : 0
  const total = exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
  const pending = pendingTargets(data, routine)
  return `<div class="page-title"><div><h1>Workout</h1><p>${active ? `Started ${dateTime.format(new Date(active.started))}` : 'Choose a routine to preview and log your sets.'}</p></div></div>
    <div class="workout-layout">
      <section class="plan">
        <div class="routine-tabs" role="group" aria-label="Routine">${routineIds.map(id => `<button type="button" data-action="routine" data-routine="${id}" aria-pressed="${routine === id}" ${active ? 'disabled' : ''}><span>GZCLP</span> ${id}</button>`).join('')}</div>
        <div class="section-line"><h2>${active ? 'Log sets' : 'Routine plan'}</h2><small>${previous ? `Last session ${shortDate.format(new Date(previous.ended))}` : 'First session'}</small></div>
        ${exercises.map(exercise => exerciseCard(exercise, active ? 'active' : 'preview', {
          previous, next: data.progression[routine],
          open: opened.has(exercise.tier), edited: overrides[exercise.tier] !== undefined, pending: pending.includes(exercise.tier),
        })).join('')}
      </section>
      <aside class="session-card" aria-label="Session overview">
        <div class="session-details"><span class="session-tag">${active ? 'In progress' : 'Session overview'}</span>
          <h2>GZCLP ${routine}</h2>
          <ul class="session-lifts">${exercises.map(exercise => `<li><span>${exercise.tier}</span>${exercise.name}</li>`).join('')}</ul>
          ${active ? `<p class="session-timer">Elapsed <strong id="workout-timer" role="timer" aria-label="Elapsed workout time">${formatDuration(Date.now() - Date.parse(active.started), true)}</strong></p>` : ''}
          <p class="session-count" id="progress-label">${active ? `${logged} of ${total} sets logged` : `${total} sets including warm-ups`}</p>
          ${active ? `<progress id="session-progress" max="${total}" value="${logged}" aria-label="Sets logged"></progress>` : ''}
          ${pending.length ? `<p class="reset-note" id="pending-targets">Set the Stage 1 ${pending.length === 1 ? 'target' : 'targets'} for ${pending.join(' and ')}.</p>` : ''}
        </div>
        <div class="session-actions">
          ${active ? '<button class="secondary danger" type="button" data-action="discard">Discard Workout</button>' : ''}
          <button class="primary session-button" type="button" data-action="${active ? 'finish' : 'start'}" ${active && pending.length ? 'disabled aria-describedby="pending-targets"' : ''}>${active ? 'Finish workout' : 'Start workout'} <span aria-hidden="true">→</span></button>
        </div>
      </aside>
    </div>`
}

function counts(exercise: Exercise): [number, number] {
  const work = workSets(exercise)
  return [work.filter(set => set.status === 'COMPLETE').length, work.filter(set => set.status === 'FAIL').length]
}

function sessionTiming(session: Session): string {
  const start = new Date(session.started)
  const end = new Date(session.ended)
  const date = shortDate.format(start)
  const endDate = shortDate.format(end)
  const duration = formatDuration(end.getTime() - start.getTime())
  return `<span class="history-timing">
    <time datetime="${html(session.started)}">${date}</time>
    <span class="history-times">
      <span>Start <time datetime="${html(session.started)}">${clockTime.format(start)}</time></span>
      <span>End <time datetime="${html(session.ended)}">${clockTime.format(end)}${date === endDate ? '' : ` (${endDate})`}</time></span>
      <span>Duration ${duration}</span>
    </span>
  </span>`
}

export function historyView(data: Data, filter: Routine | 'all', tier: Tier | 'all', selected: string | null): string {
  const session = data.sessions.find(item => item.id === selected)
  if (session) return `
    <button type="button" class="text-button back" data-action="history-back">← All sessions</button>
    <div class="page-title"><div><h1>GZCLP ${session.routine}</h1>
      <p>${sessionTiming(session)}</p>
    </div>${deleteButton(session)}</div>
    <div class="history-sections">${session.exercises.map(exercise => exerciseCard(exercise, 'history')).join('')}</div>`
  const sessions = data.sessions.filter(item => filter === 'all' || item.routine === filter).slice().reverse()
  return `
    <div class="page-title"><div><h1>History</h1><p>Review sessions and compare work-set results over time.</p></div></div>
    <div class="filter-row"><label>Routine <select id="history-filter">
      <option value="all">All routines</option>${routineIds.map(routine => `<option value="${routine}" ${filter === routine ? 'selected' : ''}>GZCLP ${routine}</option>`).join('')}
    </select></label><label>Tier <select id="tier-filter">${(['all', 'T1', 'T2', 'T3'] as const).map(value => `<option value="${value}" ${tier === value ? 'selected' : ''}>${value === 'all' ? 'All tiers' : value}</option>`).join('')}</select></label></div>
    ${sessions.length ? `<div class="history-sections">${sessions.map(item => {
      const exercises = item.exercises.filter(exercise => tier === 'all' || exercise.tier === tier)
      return `<article class="history-card">
        <div class="history-card-actions">
          <button type="button" class="history-link" data-action="history-detail" data-id="${html(item.id)}"><span><strong>GZCLP ${item.routine}</strong>${sessionTiming(item)}</span><span aria-hidden="true">→</span></button>
          ${deleteButton(item)}
        </div>
        <table><thead><tr><th scope="col">Exercise</th><th scope="col">Work load</th><th scope="col">Complete</th><th scope="col">Fail</th></tr></thead>
          <tbody>${exercises.map(exercise => {
            const [complete, fail] = counts(exercise)
            return `<tr><th scope="row">${exercise.tier} · ${exercise.name}${exercise.stage ? `<small class="history-stage">Stage ${exercise.stage}</small>` : ''}</th><td>${loadLabel(workSets(exercise)[0].load!.grams, exercise.equipment)}</td><td class="complete">${complete}</td><td class="fail">${fail}</td></tr>`
          }).join('')}</tbody>
        </table>
      </article>`
    }).join('')}</div>` : '<div class="empty"><h2>No sessions yet</h2><p>Completed workouts for the selected routine appear here.</p></div>'}`
}

function deleteButton(session: Session): string {
  return `<button type="button" class="secondary danger" data-action="delete-session" data-id="${html(session.id)}" aria-label="Delete workout GZCLP ${session.routine} from ${html(dateTime.format(new Date(session.ended)))}">Delete</button>`
}

export function settingsView(data: Data): string {
  return `<div class="page-title"><div><h1>Settings</h1><p>Set your progression increments and manage your on-device data.</p></div></div>
    <div class="settings-layout">
      <form class="panel" id="settings-form"><h2>Weight increases</h2><p>Saving recalculates upcoming targets from the last workout of each routine. Increases apply when all work sets are complete. Dumbbell weights are per hand.</p>
        ${incrementKeys.map(key => `<label class="setting-row"><span>${incrementLabels[key]}</span><span class="kg-field"><input type="number" name="${key}" min="0" step="0.001" inputmode="decimal" value="${kg(data.settings.increments[key])}" required> kg</span></label>`).join('')}
        <button type="submit" class="primary">Save increments</button>
      </form>
      <div class="settings-side">
        <section class="panel"><h2>Display</h2><label class="setting-row"><span>Keep screen awake</span><input type="checkbox" id="keep-awake" class="switch" ${data.settings.keepAwake ? 'checked' : ''}></label></section>
        <section class="panel"><h2>JSON backups</h2><p>Export your sessions, settings and next-session targets. Import replaces the saved data on this device.</p>
          ${data.active ? '<p>Finish the active workout to enable import.</p>' : ''}
          <div class="button-row"><button class="secondary" type="button" data-action="export">Export JSON</button><button class="secondary" type="button" data-action="import" ${data.active ? 'disabled' : ''}>Import JSON</button></div>
          <input type="file" id="import-file" accept=".json,application/json" hidden>
        </section>
        <section class="panel"><h2>Factory reset</h2><p>Clear completed workouts and progression.</p>
          <div class="button-row"><button class="secondary danger" type="button" data-action="factory-reset">Factory reset</button></div>
        </section>
      </div>
    </div>`
}

export function targetFeedback(requested: number | null, equipment: Equipment, load: Loading | null): string {
  if (requested === null) return 'Enter a weight in kilograms with up to three decimal places.'
  if (!load) return ''
  return `<strong>${loadLabel(load.grams, equipment)}</strong>${requested < load.grams ? ' minimum load' : ' achievable'} · ${plates(load, equipment)}`
}
