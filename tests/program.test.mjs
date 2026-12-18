import assert from 'node:assert/strict'
import test from 'node:test'
import { parseInventory, parseKg, PlateCalculator } from '../dist/gzclp-tracker/modules/plates.js'
import { deleteSession, finishWorkout, freshData, lastSession, makeExercise, planRoutine, previousSet, saveIncrements, saveReset, workSets } from '../dist/gzclp-tracker/modules/program.js'
import { applyBackup, makeBackup, readBackup } from '../dist/gzclp-tracker/modules/storage.js'

const header = 'weightKg,diameterMm,color,quantity\n'
const sample = rows => new PlateCalculator(parseInventory(header + rows))
const calculator = sample(`25,50,red,2
20,50,blue,2
15,50,yellow,2
10,50,green,4
5,50,grey,4
2.5,50,black,4
5,30,red,4
2.5,30,blue,4
1.25,30,green,8`)

test('every routine gets its independent seed stages, requested loads and achievable loads', () => {
  const expected = {
    A: [[1, 54000, 52000], [2, 30000, 27000], [null, 30000, 30000]],
    B: [[2, 29000, 27000], [1, 44000, 42000], [null, 8000, 7000]],
    C: [[1, 38000, 37000], [1, 38000, 37000], [null, 7000, 7000]],
    D: [[1, 57000, 57000], [3, 23000, 22000], [null, 35000, 35000]],
  }
  for (const [routine, rows] of Object.entries(expected)) {
    assert.deepEqual(planRoutine(calculator, freshData(), routine).map(exercise => [
      exercise.stage, exercise.requested, workSets(exercise)[0].load.grams,
    ]), rows)
  }
})

test('warm-ups use the full resolved load and fall back to the empty bar', () => {
  const exercise = makeExercise(calculator, 'A', 'T2', 2, 36000)
  const warmups = exercise.sets.filter(set => set.kind === 'warmup')
  assert.deepEqual(warmups.map(set => [set.ceiling, set.prescribed, set.load?.grams]), [
    [17000, 10, 17000], [16000, 5, 17000], [22400, 3, 22000], [28800, 2, 27000],
  ])
  assert.deepEqual(warmups[1].load, { grams: 17000, plates: [] })
  const minimum = makeExercise(calculator, 'A', 'T2', 2, 16999)
  assert.equal(minimum.requested, 17000)
  assert.equal(workSets(minimum)[0].load.grams, 17000)
})

test('uses an exact solution where a largest-plate choice loses', () => {
  const plates = sample('4,50,red,2\n3,50,blue,4\n')
  const load = plates.resolve('machine', 12000)
  assert.equal(load.grams, 12000)
  assert.deepEqual(load.plates, [{ grams: 3000, color: 'blue', perSide: 2 }])
})

test('enforces both loading symmetries and every inventory limit', () => {
  const plates = sample('5,30,red,3\n2.5,30,blue,4\n1.25,30,green,7\n2.5,50,black,3\n')
  assert.equal(plates.resolve('barbell', 50000).grams, 22000)
  assert.equal(plates.resolve('machine', 50000).grams, 5000)
  const dumbbells = plates.resolve('dumbbells', 50000)
  assert.equal(dumbbells.grams, 9500)
  assert.deepEqual(dumbbells.plates.map(plate => plate.color), ['blue', 'green'])
})

test('ties use fewer plates, then heavier weights, then earlier inventory rows', () => {
  const plates = sample('3,50,red,2\n3,50,blue,2\n2,50,black,6\n1,50,green,2\n')
  assert.deepEqual(plates.resolve('machine', 6000).plates.map(plate => plate.color), ['red'])
  assert.deepEqual(plates.resolve('machine', 8000).plates.map(plate => plate.color), ['red', 'green'])
  assert.deepEqual(plates.resolve('machine', 12000).plates.map(plate => plate.color), ['red', 'blue'])
})

test('gram arithmetic never rounds a ceiling up and validates the CSV', () => {
  const plates = sample('0.013,50,blue,4\n0.001,30,black,4\n')
  assert.equal(plates.resolve('barbell', 16999), null)
  assert.deepEqual(plates.resolve('barbell', 17000), { grams: 17000, plates: [] })
  assert.equal(plates.resolve('barbell', 17051).grams, 17026)
  assert.equal(plates.resolve('barbell', 17052).grams, 17052)
  assert.equal(parseKg('.013'), 13)
  assert.equal(parseKg('1.2340'), 1234)
  assert.equal(parseKg('0.0001'), null)
  assert.throws(() => parseInventory('bad header'), /line 1/)
  for (const row of ['0.0001,50,red,2', '5,25,red,2', '5,50,gold,2', '5,50,red,-1', '5,50,red,1.5']) {
    assert.throws(() => parseInventory(header + row), /line 2/)
  }
})

function session(data, routine, id, failTiers = []) {
  const started = new Date(Date.UTC(2026, 0, id)).toISOString()
  const exercises = planRoutine(calculator, data, routine)
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      set.status = !set.load || set.kind === 'warmup' || (failTiers.includes(exercise.tier) && set.index === 0) ? 'FAIL' : 'COMPLETE'
      set.reps = set.status === 'FAIL' ? 0 : set.prescribed
    }
  }
  data.active = { routine, id: String(id), started, exercises }
  finishWorkout(data, calculator, String(id), new Date(Date.parse(started) + 60000).toISOString())
}

test('success uses work sets only, repeats insufficient increments, and does not accumulate increments', () => {
  const data = freshData()
  session(data, 'A', 1)
  assert.deepEqual(Object.values(data.progression.A).map(item => [item.stage, item.grams, item.reason]), [
    [1, 52000, 'ceiling'], [2, 27000, 'ceiling'], [null, 30000, 'ceiling'],
  ])
  assert.deepEqual(planRoutine(calculator, data, 'A').map(exercise => exercise.requested), [52000, 27000, 30000])
  session(data, 'A', 2)
  assert.equal(data.progression.A.T1.attempted, 56000)
  data.settings.increments.t1Lower = 6000
  data.settings.increments.t3 = 6000
  session(data, 'A', 3)
  assert.equal(data.progression.A.T1.grams, 57000)
  assert.equal(data.progression.A.T3.grams, 35000)
  assert.throws(() => finishWorkout(data, calculator, '3', new Date().toISOString()), /already ended/)
})

test('next stages and pending resets are tier-specific and survive a backup round trip', () => {
  const data = freshData()
  session(data, 'D', 1, ['T2', 'T3'])
  assert.equal(data.progression.D.T2.grams, null)
  assert.deepEqual(data.progression.D.T3, { stage: null, grams: 35000, reason: 'fail', attempted: null })
  const restored = freshData()
  applyBackup(restored, readBackup(JSON.stringify(makeBackup(data))))
  saveReset(restored, calculator, 'D', 'T2', 27001)
  assert.equal(restored.progression.D.T2.grams, 27000)
  assert.equal(restored.progression.D.T2.stage, 1)
  assert.equal(planRoutine(calculator, restored, 'B')[0].stage, 2)
  assert.equal(planRoutine(calculator, restored, 'B')[0].requested, 29000)
  assert.equal(planRoutine(calculator, restored, 'B')[1].requested, 44000)
  assert.deepEqual(readBackup(JSON.stringify(makeBackup(restored))).progression, restored.progression)
})

test('saving increments recalculates upcoming targets from logged weights across routines', () => {
  const data = freshData()
  session(data, 'A', 1)
  session(data, 'B', 2, ['T2'])
  session(data, 'D', 3, ['T2'])
  saveReset(data, calculator, 'D', 'T2', 32000)
  const restored = freshData()
  applyBackup(restored, readBackup(JSON.stringify(makeBackup(data))))
  restored.active = { id: 'draft', started: new Date().toISOString(), routine: 'A', exercises: planRoutine(calculator, restored, 'A') }
  const draft = structuredClone(restored.active)

  saveIncrements(restored, calculator, { ...restored.settings.increments, t1Lower: 6000, t1Upper: 6000, t3: 6000 })
  assert.deepEqual(restored.progression.A.T1, { stage: 1, grams: 57000, reason: 'increase', attempted: 58000 })
  assert.equal(restored.progression.A.T3.grams, 35000)
  assert.equal(restored.progression.B.T1.grams, 32000)
  assert.deepEqual(restored.progression.B.T2, data.progression.B.T2)
  assert.equal(restored.progression.D.T1.grams, 62000)
  assert.deepEqual(restored.progression.D.T2, data.progression.D.T2)
  assert.equal(restored.progression.C, undefined)
  assert.deepEqual(restored.sessions, data.sessions)
  assert.deepEqual(restored.active, draft)
  assert.deepEqual(readBackup(JSON.stringify(makeBackup(restored))).progression, restored.progression)

  saveIncrements(restored, calculator, { ...restored.settings.increments, t1Lower: 0 })
  assert.equal(restored.progression.A.T1.grams, 52000)
  assert.equal(restored.progression.D.T1.grams, 57000)
})

test('after a T1 reset, inline history uses the Stage 1 work set count and keeps the full prior session', () => {
  const data = freshData()
  session(data, 'A', 1, ['T1'])
  const added = planRoutine(calculator, data, 'A')[0]
  assert.equal(added.stage, 2)
  assert.equal(previousSet(lastSession(data, 'A'), 'T1', workSets(added).at(-1)), undefined)
  session(data, 'A', 2, ['T1'])
  session(data, 'A', 3, ['T1'])
  const previous = lastSession(data, 'A')
  assert.equal(workSets(previous.exercises[0]).length, 6)
  saveReset(data, calculator, 'A', 'T1', 50000)
  const exercise = planRoutine(calculator, data, 'A')[0]
  assert.equal(workSets(exercise).length, 4)
  assert.deepEqual(workSets(exercise).map(set => previousSet(previous, 'T1', set).prescribed), [2, 2, 2, 2])
})

test('backups preserve settings, validate all sets, and cannot replace an active draft', () => {
  const data = freshData()
  data.settings.keepAwake = false
  data.settings.increments.t3 = 7250
  session(data, 'B', 1)
  const backup = makeBackup(data)
  const restored = freshData()
  applyBackup(restored, readBackup(JSON.stringify(backup)))
  assert.deepEqual(restored, data)
  restored.active = { id: 'draft', routine: 'B', started: new Date().toISOString(), exercises: planRoutine(calculator, restored, 'B') }
  const snapshot = structuredClone(restored)
  assert.throws(() => applyBackup(restored, backup), /active workout/)
  assert.deepEqual(restored, snapshot)
  const corrupted = structuredClone(backup)
  const last = corrupted.sessions[0].exercises[2].sets[2]
  last.load = { ...last.load, grams: last.load.grams + 1 }
  assert.throws(() => readBackup(JSON.stringify(corrupted)), /sets\[2\]\.load\.grams/)
  assert.throws(() => readBackup(JSON.stringify({ ...backup, version: 2 })), /unsupported/)
})

test('a workout can leave both Stage 3 resets pending and resolve them independently', () => {
  const data = freshData()
  session(data, 'D', 1, ['T1'])
  session(data, 'D', 2, ['T1'])
  session(data, 'D', 3, ['T1', 'T2'])
  const restored = freshData()
  applyBackup(restored, readBackup(JSON.stringify(makeBackup(data))))
  assert.equal(restored.progression.D.T1.grams, null)
  assert.equal(restored.progression.D.T2.grams, null)
  saveIncrements(restored, calculator, { ...restored.settings.increments, t1Lower: 6000 })
  assert.equal(restored.progression.D.T1.grams, null)
  assert.equal(restored.progression.D.T2.grams, null)
  saveReset(restored, calculator, 'D', 'T1', 42000)
  assert.equal(restored.progression.D.T1.grams, 42000)
  assert.equal(restored.progression.D.T2.grams, null)
  saveReset(restored, calculator, 'D', 'T2', 22000)
  assert.deepEqual(planRoutine(calculator, restored, 'D').slice(0, 2).map(exercise => exercise.stage), [1, 1])
})

test('version 1 backups preserve both legacy unachievable warm-ups and new empty-bar warm-ups', () => {
  const data = freshData()
  session(data, 'A', 1)
  const legacy = JSON.parse(JSON.stringify(makeBackup(data)))
  const legacySet = legacy.sessions[0].exercises[1].sets[1]
  legacySet.load = null
  assert.equal(legacySet.status, 'FAIL')
  assert.equal(legacySet.reps, 0)
  assert.equal(readBackup(JSON.stringify(legacy)).sessions[0].exercises[1].sets[1].load, null)
  const current = makeBackup(data)
  assert.equal(current.version, 1)
  assert.equal(readBackup(JSON.stringify(current)).sessions[0].exercises[1].sets[1].load.grams, 17000)
})

test('deleting the latest session restores progression from the newest remaining session', () => {
  const data = freshData()
  session(data, 'A', 1)
  session(data, 'C', 2)
  session(data, 'A', 3, ['T1'])
  session(data, 'A', 4, ['T1'])
  const unrelated = structuredClone(data.progression.C)
  deleteSession(data, calculator, '1')
  assert.equal(data.progression.A.T1.stage, 3)
  deleteSession(data, calculator, '4')
  assert.equal(data.progression.A.T1.stage, 2)
  assert.deepEqual(data.progression.C, unrelated)
  deleteSession(data, calculator, '3')
  assert.equal(data.progression.A, undefined)
  assert.deepEqual(readBackup(JSON.stringify(makeBackup(data))).progression, { C: unrelated })
})
