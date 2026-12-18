import { baseGrams } from './plates.js'
import { freshData, incrementKeys, routineIds, tiers, workReps, routines, warmupCeiling, type Data, type Routine } from './program.js'

type ObjectValue = Record<string, unknown>

export type Backup = { version: 1; exportedAt: string } & Omit<Data, 'active'>

export function makeBackup(data: Data): Backup {
  return { version: 1, exportedAt: new Date().toISOString(), sessions: data.sessions, settings: data.settings, progression: data.progression }
}

function check(condition: unknown, path: string): asserts condition {
  if (!condition) throw new Error(`Invalid backup field: ${path}.`)
}

function object(value: unknown, path: string): ObjectValue {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), path)
  return value as ObjectValue
}

const integer = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min
const isRoutine = (value: unknown): value is Routine => routineIds.some(routine => routine === value)
const date = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value

export function readBackup(json: string): Backup {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('Choose a valid JSON backup file.')
  }
  const backup = object(raw, 'backup')
  if (backup.version !== 1) throw new Error('This backup version is unsupported.')
  check(date(backup.exportedAt), 'exportedAt')
  const settings = object(backup.settings, 'settings')
  check(typeof settings.keepAwake === 'boolean', 'settings.keepAwake')
  const increments = object(settings.increments, 'settings.increments')
  for (const key of incrementKeys) check(integer(increments[key]), `settings.increments.${key}`)
  check(Array.isArray(backup.sessions), 'sessions')

  const ids = new Set<string>()
  const latest = new Map<Routine, ObjectValue>()
  for (const [i, entry] of backup.sessions.entries()) {
    const path = `sessions[${i}]`
    const session = object(entry, path)
    const { routine, id, started, ended, exercises } = session
    check(isRoutine(routine), `${path}.routine`)
    check(typeof id === 'string' && id.length > 0 && !ids.has(id), `${path}.id`)
    ids.add(id)
    check(date(started) && date(ended) && started <= ended, `${path}.timestamps`)
    const previous = latest.get(routine)
    if (!previous || String(previous.ended) <= ended) latest.set(routine, session)
    check(Array.isArray(exercises) && exercises.length === tiers.length, `${path}.exercises`)

    for (const [j, tier] of tiers.entries()) {
      const exercise = object(exercises[j], `${path}.exercises[${j}]`)
      const location = `${path}.${tier}`
      const { stage, requested, sets } = exercise
      const { name, equipment } = routines[routine][tier]
      const base = baseGrams[equipment]
      check(exercise.tier === tier && exercise.name === name && exercise.equipment === equipment, location)
      check(tier === 'T3' ? stage === null : (stage === 1 || stage === 2 || stage === 3), `${location}.stage`)
      check(integer(requested, base), `${location}.requested`)
      const warmups = tier === 'T3' ? 0 : 4
      const work = workReps(tier, stage as 1 | 2 | 3 | null)
      check(Array.isArray(sets) && sets.length === warmups + work.length, `${location}.sets`)
      const workLoad = object(object(sets[warmups], location).load, `${location}.work.load`)
      check(integer(workLoad.grams, base), `${location}.work.load.grams`)
      for (const [k, item] of sets.entries()) {
        const label = `${location}.sets[${k}]`
        const set = object(item, label)
        const isWarmup = k < warmups
        const ceiling = isWarmup ? warmupCeiling(workLoad.grams, k) : requested
        check(set.kind === (isWarmup ? 'warmup' : 'work') && set.index === (isWarmup ? k : k - warmups), label)
        check(set.prescribed === (isWarmup ? [10, 5, 3, 2][k] : work[k - warmups]), `${label}.prescribed`)
        check(set.ceiling === ceiling, `${label}.ceiling`)
        check(integer(set.reps) && (set.status === 'FAIL' || set.status === 'COMPLETE'), `${label}.result`)
        if (isWarmup && ceiling < base && set.load === null) {
          check(set.status === 'FAIL' && set.reps === 0, `${label}.load`)
          continue
        }
        const load = object(set.load, `${label}.load`)
        check(integer(load.grams, base) && load.grams <= Math.max(ceiling, base), `${label}.load.grams`)
        check(isWarmup || load.grams === workLoad.grams, `${label}.load.grams`)
        check(Array.isArray(load.plates), `${label}.load.plates`)
        let total = base
        for (const item of load.plates) {
          const plate = object(item, `${label}.plate`)
          check(integer(plate.grams, 1) && integer(plate.perSide, 1), `${label}.plate`)
          check(['red', 'green', 'blue', 'yellow', 'grey', 'black'].some(color => color === plate.color), `${label}.plate.color`)
          total += plate.grams * plate.perSide * 2
        }
        check(total === load.grams, `${label}.load.grams`)
      }
    }
  }

  const progression = object(backup.progression, 'progression')
  for (const key of Object.keys(progression)) check(isRoutine(key) && latest.has(key), `progression.${key}`)
  for (const [routine, session] of latest) {
    const next = object(progression[routine], `progression.${routine}`)
    for (const [index, tier] of tiers.entries()) {
      const path = `progression.${routine}.${tier}`
      const { stage, grams, reason, attempted } = object(next[tier], path)
      const exercise = (session.exercises as Data['sessions'][number]['exercises'])[index]
      const work = exercise.sets.filter(set => set.kind === 'work')
      const previous = work[0].load!.grams
      const failed = work.some(set => set.status === 'FAIL')
      if (failed && exercise.stage === 3) {
        check(reason === 'reset' && stage === 1, path)
        check(grams === null ? attempted === null : integer(grams, baseGrams[exercise.equipment]) && integer(attempted, grams), path)
      } else if (failed) {
        const expectedStage = exercise.stage === null ? null : exercise.stage + 1
        check(reason === 'fail' && stage === expectedStage && grams === previous && attempted === null, path)
      } else {
        check(stage === exercise.stage && integer(grams, baseGrams[exercise.equipment]) && integer(attempted, Math.max(grams, previous)), path)
        check(reason === (grams === previous ? 'ceiling' : grams > previous ? 'increase' : 'inventory'), path)
      }
    }
  }
  return {
    version: 1, exportedAt: backup.exportedAt,
    settings: { keepAwake: settings.keepAwake, increments: Object.fromEntries(incrementKeys.map(key => [key, increments[key]])) as Data['settings']['increments'] },
    sessions: (backup.sessions as Data['sessions']).sort((a, b) => a.ended.localeCompare(b.ended)),
    progression: progression as Data['progression'],
  }
}

export function applyBackup(data: Data, backup: Backup): void {
  if (data.active) throw new Error('Finish the active workout before importing.')
  data.sessions = backup.sessions
  data.settings = backup.settings
  data.progression = backup.progression
}

export function openStorage(): Promise<Storage> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gzclp-tracker', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('tracker')
    request.onsuccess = () => resolve(new Storage(request.result))
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close other copies of the tracker and reload.'))
  })
}

export class Storage {
  constructor(private db: IDBDatabase) {}

  read(): Promise<Data> {
    return this.transaction()
  }

  update(mutate: (data: Data) => void): Promise<Data> {
    return this.transaction(mutate)
  }

  private transaction(mutate?: (data: Data) => void): Promise<Data> {
    return new Promise((resolve, reject) => {
      const tx = mutate
        ? this.db.transaction('tracker', 'readwrite', { durability: 'strict' })
        : this.db.transaction('tracker', 'readonly')
      const store = tx.objectStore('tracker')
      const request = store.get('data')
      let data: Data
      let failure: unknown
      request.onsuccess = () => {
        data = request.result ?? freshData()
        for (const exercise of data.active?.exercises ?? []) {
          for (const set of exercise.sets) {
            set.load ??= { grams: baseGrams[exercise.equipment], plates: [] }
          }
        }
        if (!mutate) return
        try {
          mutate(data)
          store.put(data, 'data')
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => resolve(data)
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('The tracker could not save this change.'))
    })
  }
}
