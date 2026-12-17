import { baseGrams, type Equipment, type Loading } from './plates.js'
import {
  fullyLogged, incrementKeys, incrementLabels, lastSession, previousSet, routineIds, workSets,
  type Data, type Exercise, type Routine, type Session, type SetEntry, type Tier,
} from './program.js'

export const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function html(value: unknown): string {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

export const kg = (grams: number): string => (grams / 1000).toFixed(3).replace(/\.?0+$/, '')
export const loadLabel = (grams: number, equipment: Equipment): string =>
  `${kg(grams)} kg${equipment === 'dumbbells' ? ' each' : ''}`

export function plates(load: Loading | null, equipment: Equipment): string {
  if (!load) return '<span class="unavailable">Not achievable</span>'
  if (!load.plates.length) {
    const name = { barbell: 'Empty bar', machine: 'Unloaded machine', dumbbells: 'Unloaded dumbbell pair' }[equipment]
    return `<span class="plate-empty">${name}</span>`
  }
  const labels = load.plates.map(plate => `<span class="plate"><i class="dot ${plate.color}" aria-hidden="true"></i>${plate.perSide}×${kg(plate.grams)} kg ${plate.color}</span>`)
  return `<span class="plate-list">${labels.join('')} <small>per side${equipment === 'dumbbells' ? ' of each dumbbell' : ''}</small></span>`
}

function previousLabel(previous: SetEntry | undefined, equipment: Equipment): string {
  if (!previous) return ''
  const load = previous.load ? loadLabel(previous.load.grams, equipment) : 'Not achievable'
  const badge = previous.status === 'COMPLETE' ? 'complete' : 'fail'
  return `<span class="prior">Last <span>${load} · ${previous.reps} ${previous.reps === 1 ? 'rep' : 'reps'} · <span class="${badge}">${previous.status}</span></span></span>`
}

function setRow(set: SetEntry, exercise: Exercise, previous: SetEntry | undefined, mode: 'preview' | 'active' | 'history'): string {
  const { equipment, tier } = exercise
  const label = `${set.kind === 'warmup' ? 'Warm-up' : 'Work set'} ${set.index + 1}`
  const identity = `${tier} ${label.toLowerCase()}`
  const actual = mode === 'active' ? `
      <div class="set-controls">
        <label class="actual"><span>Reps</span><input type="number" inputmode="numeric" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1"
          aria-label="Actual reps for ${identity}" value="${set.reps ?? ''}" data-reps ${set.load ? '' : 'readonly'}></label>
        <button type="button" class="mark complete" data-mark="COMPLETE" aria-label="COMPLETE ${identity}" aria-pressed="${set.status === 'COMPLETE'}" ${set.load ? '' : 'disabled'}>✓</button>
        <button type="button" class="mark fail" data-mark="FAIL" aria-label="FAIL ${identity}" aria-pressed="${set.status === 'FAIL'}">×</button>
      </div>` : mode === 'history'
    ? `<span class="result ${set.status === 'COMPLETE' ? 'complete' : 'fail'}">${set.reps} ${set.reps === 1 ? 'rep' : 'reps'} · ${set.status}</span>`
    : ''
  return `<li class="set-row" data-tier="${tier}" data-kind="${set.kind}" data-index="${set.index}">
    <div class="set-main">
      <span class="set-number ${set.kind === 'warmup' ? 'warmup-number' : ''}" aria-label="${label}">${set.kind === 'warmup' ? 'W' : ''}${set.index + 1}</span>
      <div class="set-load">
        <div class="set-value">${set.load ? `<strong>${loadLabel(set.load.grams, equipment)}</strong>` : ''}${plates(set.load, equipment)}</div>
        <span class="prescribed">${set.prescribed} prescribed reps${set.load ? '' : ` · ${loadLabel(set.ceiling, equipment)} ceiling`}</span>
      </div>
      ${actual}
    </div>
    ${previousLabel(previous, equipment)}
  </li>`
}

function exerciseCard(exercise: Exercise, mode: 'preview' | 'active' | 'history', previous?: Session, next?: Data['progression'][Routine], open = true, edited = false): string {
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
  if (mode === 'preview' && step?.reason === 'reset' && step.grams === null) reason = 'Stage 3 reset. Choose a new target to start this routine.'
  const rounded = load && load.grams !== requested ? `${loadLabel(requested, equipment)} requested` : ''
  const prescription = tier === 'T3' ? '10 / 10 / 15 reps' : `${work.length} × ${work[0].prescribed} reps`
  return `<details class="exercise" data-exercise="${tier}" ${open ? 'open' : ''}>
    <summary>
      <span class="tier ${tier.toLowerCase()}">${tier}</span>
      <span class="exercise-title"><span>${exercise.name}</span><small>${stage ? `Stage ${stage} · ` : ''}${prescription}</small></span>
      <span class="exercise-weight"><strong>${load ? loadLabel(load.grams, equipment) : 'Not achievable'}</strong><small>${rounded || 'Work load'}</small></span>
      <span class="chevron" aria-hidden="true">⌄</span>
    </summary>
    <div class="exercise-content">
      ${mode === 'history' ? '' : `<div class="exercise-actions">
        ${reason ? `<p>${reason}</p>` : ''}
        <button class="text-button" type="button" data-action="target" data-tier="${tier}">${step?.reason === 'reset' && step.grams === null ? 'Set reset target' : 'Edit target'}</button>
      </div>`}
      <ul class="sets">${exercise.sets.map((set, index) => `${index > 0 && exercise.sets[index - 1].kind !== set.kind ? '<li class="set-divider" aria-hidden="true">Work sets</li>' : index === 0 ? `<li class="set-divider" aria-hidden="true">${set.kind === 'warmup' ? 'Warm-ups' : 'Work sets'}</li>` : ''}${setRow(set, exercise, previousSet(previous, tier, set), mode)}`).join('')}</ul>
    </div>
  </details>`
}

export function workoutView(data: Data, routine: Routine, exercises: Exercise[], opened: Set<Tier>, overrides: Partial<Record<Tier, number>>): string {
  const previous = lastSession(data, routine)
  const active = data.active
  const logged = active ? active.exercises.flatMap(exercise => exercise.sets).filter(fullyLogged).length : 0
  const total = exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
  const pending = Object.values(data.progression[routine] ?? {}).filter(next => next.grams === null).length
  return `<div class="page-title"><div><h1>Workout</h1><p>${active ? `Started ${dateTime.format(new Date(active.started))}` : 'Choose a routine to preview and log your sets.'}</p></div></div>
    <div class="workout-layout">
      <section class="plan">
        <div class="routine-tabs" role="group" aria-label="Routine">${routineIds.map(id => `<button type="button" data-action="routine" data-routine="${id}" aria-pressed="${routine === id}" ${active ? 'disabled' : ''}><span>GZCLP</span> ${id}</button>`).join('')}</div>
        <div class="section-line"><h2>${active ? 'Log sets' : 'Routine plan'}</h2><small>${previous ? `Last session ${shortDate.format(new Date(previous.ended))}` : 'First session'}</small></div>
        ${exercises.map(exercise => exerciseCard(exercise, active ? 'active' : 'preview', previous, active ? undefined : data.progression[routine], opened.has(exercise.tier), overrides[exercise.tier] !== undefined)).join('')}
      </section>
      <aside class="session-card" aria-label="Session overview">
        <div class="session-details"><span class="session-tag">${active ? 'In progress' : 'Session overview'}</span>
          <h2>GZCLP ${routine}</h2>
          <ul class="session-lifts">${exercises.map(exercise => `<li><span>${exercise.tier}</span>${exercise.name}</li>`).join('')}</ul>
          <p class="session-count" id="progress-label">${active ? `${logged} of ${total} sets logged` : `${total} sets including warm-ups`}</p>
          ${active ? `<progress id="session-progress" max="${total}" value="${logged}" aria-label="Sets logged"></progress>` : ''}
          ${pending && !active ? `<p class="reset-note">${pending === 1 ? '1 tier needs' : `${pending} tiers need`} a reset target.</p>` : ''}
        </div>
        <button class="primary session-button" type="button" data-action="${active ? 'finish' : 'start'}">${active ? 'Finish workout' : 'Start workout'} <span aria-hidden="true">→</span></button>
      </aside>
    </div>`
}

function counts(exercise: Exercise): [number, number] {
  const work = workSets(exercise)
  return [work.filter(set => set.status === 'COMPLETE').length, work.filter(set => set.status === 'FAIL').length]
}

export function historyView(data: Data, filter: Routine | 'all', tier: Tier | 'all', selected: string | null): string {
  const session = data.sessions.find(item => item.id === selected)
  if (session) return `
    <button type="button" class="text-button back" data-action="history-back">← All sessions</button>
    <div class="page-title"><div><h1>GZCLP ${session.routine}</h1>
      <p>Started ${dateTime.format(new Date(session.started))}<br>Finished ${dateTime.format(new Date(session.ended))}</p>
    </div></div>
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
        <button type="button" class="history-link" data-action="history-detail" data-id="${html(item.id)}"><span><strong>GZCLP ${item.routine}</strong><small>${dateTime.format(new Date(item.ended))}</small></span><span aria-hidden="true">→</span></button>
        <table><thead><tr><th scope="col">Exercise</th><th scope="col">Work load</th><th scope="col">Complete</th><th scope="col">Fail</th></tr></thead>
          <tbody>${exercises.map(exercise => {
            const [complete, fail] = counts(exercise)
            return `<tr><th scope="row">${exercise.tier} · ${exercise.name}</th><td>${loadLabel(workSets(exercise)[0].load!.grams, exercise.equipment)}</td><td class="complete">${complete}</td><td class="fail">${fail}</td></tr>`
          }).join('')}</tbody>
        </table>
      </article>`
    }).join('')}</div>` : '<div class="empty"><h2>No sessions yet</h2><p>Completed workouts for the selected routine appear here.</p></div>'}`
}

export function settingsView(data: Data): string {
  return `<div class="page-title"><div><h1>Settings</h1><p>Set your progression increments and manage your on-device data.</p></div></div>
    <div class="settings-layout">
      <form class="panel" id="settings-form"><h2>Weight increases</h2><p>Increases apply after all work sets are complete. Dumbbell weights are per hand.</p>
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
      </div>
    </div>`
}

export function targetFeedback(requested: number | null, equipment: Equipment, load: Loading | null): string {
  if (requested === null) return 'Enter a weight in kilograms with up to three decimal places.'
  if (!load) return `Not achievable. The equipment base is ${loadLabel(baseGrams[equipment], equipment)}.`
  return `<strong>${loadLabel(load.grams, equipment)}</strong> achievable · ${plates(load, equipment)}`
}
