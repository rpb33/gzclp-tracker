import { baseGrams, type Equipment, type Loading, type PlateCalculator } from './plates.js'

export const routineIds = ['A', 'B', 'C', 'D'] as const
export const tiers = ['T1', 'T2', 'T3'] as const
export type Routine = typeof routineIds[number]
export type Tier = typeof tiers[number]
export type Stage = 1 | 2 | 3
export type Status = 'COMPLETE' | 'FAIL'
export type Increment = keyof typeof defaultIncrements
export type Settings = { increments: Record<Increment, number>; keepAwake: boolean }

export const defaultIncrements = { t1Lower: 4000, t1Upper: 2000, t2Lower: 2000, t2Upper: 1000, t3: 1000 }
export const incrementLabels: Record<Increment, string> = {
  t1Lower: 'T1 lower body', t1Upper: 'T1 upper body',
  t2Lower: 'T2 lower body', t2Upper: 'T2 upper body', t3: 'T3 pulling',
}
export const incrementKeys = Object.keys(defaultIncrements) as Increment[]

type Prescription = {
  name: string; equipment: Equipment; stage: Stage | null; requested: number; increment: Increment
}

export const routines: Record<Routine, Record<Tier, Prescription>> = {
  A: {
    T1: { name: 'Squat', equipment: 'barbell', stage: 1, requested: 54000, increment: 't1Lower' },
    T2: { name: 'Bench press', equipment: 'barbell', stage: 2, requested: 30000, increment: 't2Upper' },
    T3: { name: 'Lat pulldown', equipment: 'machine', stage: null, requested: 30000, increment: 't3' },
  },
  B: {
    T1: { name: 'Overhead press', equipment: 'barbell', stage: 2, requested: 29000, increment: 't1Upper' },
    T2: { name: 'Deadlift', equipment: 'barbell', stage: 1, requested: 44000, increment: 't2Lower' },
    T3: { name: 'Bicep curl', equipment: 'dumbbells', stage: null, requested: 8000, increment: 't3' },
  },
  C: {
    T1: { name: 'Bench press', equipment: 'barbell', stage: 1, requested: 38000, increment: 't1Upper' },
    T2: { name: 'Squat', equipment: 'barbell', stage: 1, requested: 38000, increment: 't2Lower' },
    T3: { name: 'Chest fly', equipment: 'dumbbells', stage: null, requested: 7000, increment: 't3' },
  },
  D: {
    T1: { name: 'Deadlift', equipment: 'barbell', stage: 1, requested: 57000, increment: 't1Lower' },
    T2: { name: 'Overhead press', equipment: 'barbell', stage: 3, requested: 23000, increment: 't2Upper' },
    T3: { name: 'Seated row', equipment: 'machine', stage: null, requested: 35000, increment: 't3' },
  },
}

export type SetEntry = {
  kind: 'warmup' | 'work'; index: number; prescribed: number; ceiling: number
  load: Loading | null; reps: number | null; status: Status | null
}

export type Exercise = {
  tier: Tier; name: string; equipment: Equipment; stage: Stage | null; requested: number; sets: SetEntry[]
}

export type Workout = { id: string; routine: Routine; started: string; exercises: Exercise[] }
export type Session = Workout & { ended: string }
export type Next = {
  stage: Stage | null; grams: number | null; reason: 'increase' | 'ceiling' | 'inventory' | 'fail' | 'reset'
  attempted: number | null
}
export type Progression = Partial<Record<Routine, Record<Tier, Next>>>
export type Data = {
  settings: Settings; sessions: Session[]; progression: Progression
  active: (Workout & { pendingTargets?: Tier[] }) | null
}

export const freshData = (): Data => ({
  settings: { increments: { ...defaultIncrements }, keepAwake: true },
  sessions: [], progression: {}, active: null,
})

export function workReps(tier: Tier, stage: Stage | null): number[] {
  if (tier === 'T3') return [10, 10, 15]
  const level = stage ?? 1
  if (tier === 'T1') return Array<number>(level + 3).fill(5 - level)
  return Array<number>(3).fill(12 - 2 * level)
}

export function warmupCeiling(grams: number, index: number): number {
  if (index === 0) return 17000
  return percentFloor(grams, [50, 70, 90][index - 1])
}

function percentFloor(grams: number, percent: number): number {
  return Math.floor(grams / 100) * percent + Math.floor((grams % 100) * percent / 100)
}

export function makeExercise(calculator: PlateCalculator, routine: Routine, tier: Tier, stage: Stage | null, requested: number): Exercise {
  const { name, equipment } = routines[routine][tier]
  requested = Math.max(requested, baseGrams[equipment])
  const load = loadOrBase(calculator, equipment, requested)
  const warmups = tier === 'T3' ? [] : [10, 5, 3, 2].map((prescribed, index) => ({
    prescribed,
    ceiling: warmupCeiling(load.grams, index),
  }))
  return {
    tier, name, equipment, stage, requested,
    sets: [
      ...warmups.map(({ ceiling, prescribed }, index): SetEntry => ({
        kind: 'warmup', index, prescribed, ceiling, load: loadOrBase(calculator, equipment, ceiling), reps: null, status: null,
      })),
      ...workReps(tier, stage).map((prescribed, index): SetEntry => ({
        kind: 'work', index, prescribed, ceiling: requested, load, reps: null, status: null,
      })),
    ],
  }
}

export function loadOrBase(calculator: PlateCalculator, equipment: Equipment, ceiling: number): Loading {
  return calculator.resolve(equipment, ceiling) ?? { grams: baseGrams[equipment], plates: [] }
}

export function planRoutine(calculator: PlateCalculator, data: Data, routine: Routine, overrides: Partial<Record<Tier, number>> = {}): Exercise[] {
  return tiers.map(tier => {
    const seed = routines[routine][tier]
    const next = data.progression[routine]?.[tier]
    return makeExercise(
      calculator, routine, tier, next?.stage ?? seed.stage,
      overrides[tier] ?? next?.grams ?? (next ? baseGrams[seed.equipment] : seed.requested),
    )
  })
}

export function workSets(exercise: Exercise): SetEntry[] {
  return exercise.sets.filter(set => set.kind === 'work')
}

export function fullyLogged(set: SetEntry): boolean {
  return set.reps !== null && (set.load ? set.status !== null : set.status === 'FAIL' && set.reps === 0)
}

export function lastSession(data: Data, routine: Routine): Session | undefined {
  return data.sessions.findLast(session => session.routine === routine)
}

export function pendingTargets(data: Data, routine: Routine): Tier[] {
  if (data.active?.routine === routine) return data.active.pendingTargets ?? []
  return tiers.filter(tier => data.progression[routine]?.[tier].grams === null)
}

export function previousSet(session: Session | undefined, tier: Tier, set: SetEntry): SetEntry | undefined {
  return session?.exercises.find(exercise => exercise.tier === tier)?.sets.find(
    previous => previous.kind === set.kind && previous.index === set.index,
  )
}

export function finishWorkout(data: Data, calculator: PlateCalculator, id: string, ended: string): void {
  const workout = data.active
  if (workout?.id !== id) throw new Error('This workout has already ended or changed.')
  if (workout.pendingTargets?.length) throw new Error('Set the new Stage 1 targets via Edit Target.')
  if (workout.exercises.some(exercise => exercise.sets.some(set => !fullyLogged(set)))) {
    throw new Error('Enter actual reps and choose COMPLETE or FAIL for every set.')
  }
  const { id: sessionId, routine, started, exercises } = workout
  const endTime = Math.max(Date.parse(ended), Date.parse(started))
  const session = { id: sessionId, routine, started, exercises, ended: new Date(endTime).toISOString() }
  const progression = nextProgression(session, calculator, data.settings)
  data.sessions.push(session)
  data.sessions.sort((a, b) => a.ended.localeCompare(b.ended))
  data.progression[routine] = progression
  data.active = null
}

function nextProgression(workout: Workout, calculator: PlateCalculator, settings: Settings): Record<Tier, Next> {
  const next = {} as Record<Tier, Next>
  for (const exercise of workout.exercises) {
    const { tier, stage, equipment } = exercise
    const work = workSets(exercise)
    const grams = work[0].load?.grams
    if (grams === undefined) throw new Error('Set an achievable work target before finishing.')
    if (work.some(set => set.status === 'FAIL')) {
      if (stage === 3) next[tier] = { stage: 1, grams: null, reason: 'reset', attempted: null }
      else next[tier] = { stage: stage === null ? null : stage === 1 ? 2 : 3, grams, reason: 'fail', attempted: null }
      continue
    }
    const increment = settings.increments[routines[workout.routine][tier].increment]
    const attempted = Math.min(Number.MAX_SAFE_INTEGER, grams + increment)
    const resolved = calculator.resolve(equipment, attempted)?.grams ?? grams
    const reason = resolved === grams ? 'ceiling' : resolved > grams ? 'increase' : 'inventory'
    next[tier] = { stage, grams: resolved, reason, attempted }
  }
  return next
}

export function saveIncrements(data: Data, calculator: PlateCalculator, increments: Settings['increments']): void {
  data.settings.increments = increments
  for (const routine of routineIds) {
    const session = lastSession(data, routine)
    if (!session) continue
    const next = nextProgression(session, calculator, data.settings)
    for (const tier of tiers) {
      const saved = data.progression[routine]?.[tier]
      if (next[tier].reason === 'reset' && saved?.reason === 'reset') next[tier] = saved
    }
    data.progression[routine] = next
  }
}

export function saveReset(data: Data, calculator: PlateCalculator, routine: Routine, tier: Tier, requested: number): void {
  if (!pendingTargets(data, routine).includes(tier)) throw new Error('This reset has already been resolved.')
  const equipment = routines[routine][tier].equipment
  requested = Math.max(requested, baseGrams[equipment])
  const next = data.progression[routine]?.[tier]
  if (next?.reason === 'reset' && next.grams === null) {
    next.grams = loadOrBase(calculator, equipment, requested).grams
    next.attempted = requested
  }
  const active = data.active
  if (active?.routine === routine) {
    active.exercises = active.exercises.map(exercise => exercise.tier === tier
      ? makeExercise(calculator, routine, tier, 1, requested)
      : exercise)
    active.pendingTargets = active.pendingTargets?.filter(item => item !== tier)
  }
}

export function deleteSession(data: Data, calculator: PlateCalculator, id: string): void {
  const index = data.sessions.findIndex(session => session.id === id)
  if (index === -1) throw new Error('This workout has already been deleted.')
  const session = data.sessions[index]
  const latest = lastSession(data, session.routine)
  data.sessions.splice(index, 1)
  if (latest?.id !== id) return
  const previous = lastSession(data, session.routine)
  if (previous) data.progression[session.routine] = nextProgression(previous, calculator, data.settings)
  else delete data.progression[session.routine]
}
