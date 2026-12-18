import { routineIds, routines, tiers, workSets, type Session, type Stage, type Tier } from './program.js'
import type { Equipment } from './plates.js'
import { dateTime, html, kg, loadLabel, shortDate } from './views.js'

export const dateRanges = [
  ['week', 'Last week'], ['month', 'Last month'], ['three-months', 'Last three months'],
  ['six-months', 'Last 6 months'], ['all', 'All'],
] as const
export const sessionRanges = [['5', 'Last 5 sessions'], ['10', 'Last 10 sessions'], ['all', 'All']] as const
export type ChartFilters = {
  axis: 'session' | 'date'
  dateRange: typeof dateRanges[number][0]
  sessionRange: typeof sessionRanges[number][0]
}

type Point = { time: number; sessionNumber: number; grams: number; tier: Tier; stage: Stage | null; failed: boolean }
type ChartAxis = { mode: ChartFilters['axis']; first: number; last: number }
const exercises = new Map<string, { equipment: Equipment; tiers: Set<Tier> }>()
for (const id of routineIds) {
  for (const tier of tiers) {
    const { name, equipment } = routines[id][tier]
    const exercise = exercises.get(name) ?? { equipment, tiers: new Set<Tier>() }
    exercise.tiers.add(tier)
    exercises.set(name, exercise)
  }
}

const graph = { left: 62, right: 400, top: 18, bottom: 167 }
const day = 86_400_000
const tickDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function dateCutoff(now: Date, range: Exclude<ChartFilters['dateRange'], 'all'>): number {
  const cutoff = new Date(now)
  if (range === 'week') {
    cutoff.setDate(cutoff.getDate() - 7)
  } else {
    const months = { month: 1, 'three-months': 3, 'six-months': 6 }[range]
    const dayOfMonth = cutoff.getDate()
    cutoff.setMonth(cutoff.getMonth() - months, 1)
    const endOfMonth = new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate()
    cutoff.setDate(Math.min(dayOfMonth, endOfMonth))
  }
  return cutoff.getTime()
}

function weightStep(range: number): number {
  const rough = Math.max(250, range / 4)
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 2.5, 5, 10].find(step => step * magnitude >= rough) ?? 10) * magnitude
}

function axisTicks({ mode, first, last }: ChartAxis): { value: number; label: string }[] {
  const span = last - first
  if (mode === 'session') {
    const count = Math.min(span, 4)
    return Array.from({ length: count + 1 }, (_, index) => {
      const value = count ? first + Math.round(span * index / count) : first
      return { value, label: String(value) }
    })
  }
  const dailyTicks = span >= 2 * day
  const dateTicks = first === last ? [first] : dailyTicks ? [first, first + span / 2, last] : [first, last]
  const format = dailyTicks && new Date(first).getFullYear() === new Date(last).getFullYear()
    ? tickDate : dailyTicks || !span ? shortDate : dateTime
  return dateTicks.map(value => ({ value, label: format.format(value) }))
}

function chart(name: string, perHand: boolean, points: Point[], axis: ChartAxis): string {
  const { mode, first, last } = axis
  const span = last - first
  const ticks = axisTicks(axis)
  const minWeight = points.reduce((min, point) => Math.min(min, point.grams), Infinity)
  const maxWeight = points.reduce((max, point) => Math.max(max, point.grams), 0)
  const step = weightStep(maxWeight - minWeight)
  const low = Math.max(0, Math.floor(minWeight / step) * step - step)
  const high = Math.ceil(maxWeight / step) * step + step
  const yTicks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step)
  const x = (value: number) => span ? graph.left + (value - first) / span * (graph.right - graph.left) : (graph.left + graph.right) / 2
  const y = (grams: number) => graph.bottom - (grams - low) / (high - low) * (graph.bottom - graph.top)
  const coordinates = (point: Point) => `${x(mode === 'session' ? point.sessionNumber : point.time)},${y(point.grams)}`
  const weightTitle = perHand ? 'Weight (kg per dumbbell)' : 'Weight (kg)'
  const axisTitle = mode === 'session' ? 'Session number' : 'Calendar date'

  return `<svg class="progress-chart" viewBox="0 0 420 224" role="group" aria-label="${html(name)} weight by ${axisTitle.toLowerCase()}">
    <g aria-hidden="true">
      ${yTicks.map(tick => `<line class="chart-grid" x1="${graph.left}" x2="${graph.right}" y1="${y(tick)}" y2="${y(tick)}"/>
        <text x="${graph.left - 8}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${kg(tick)}</text>`).join('')}
      <path class="chart-axis" d="M${graph.left} ${graph.top}V${graph.bottom}H${graph.right}"/>
      ${ticks.map(({ value, label }, index) => `<text x="${x(value)}" y="${graph.bottom + 22}" text-anchor="${span && index === 0 ? 'start' : span && index === ticks.length - 1 ? 'end' : 'middle'}">${html(label)}</text>`).join('')}
      <text x="${(graph.left + graph.right) / 2}" y="216" text-anchor="middle">${axisTitle}</text>
      <text transform="translate(14 ${(graph.top + graph.bottom) / 2}) rotate(-90)" text-anchor="middle">${weightTitle}</text>
      ${tiers.map(tier => {
        const trace = points.filter(point => point.tier === tier)
        return trace.length > 1
          ? `<polyline class="trace ${tier.toLowerCase()}" points="${trace.map(coordinates).join(' ')}"/>`
          : ''
      }).join('')}
    </g>
    ${points.map(point => {
      const result = point.failed ? 'FAIL' : 'COMPLETE'
      const name = `Session ${point.sessionNumber} · ${dateTime.format(point.time)} · ${point.tier}${point.stage === null ? '' : ` Stage ${point.stage}`} · ${kg(point.grams)} kg${perHand ? ' per dumbbell' : ''} · ${result}`
      return `<g class="chart-point ${point.failed ? 'fail' : 'complete'}" tabindex="0" role="img" aria-label="${html(name)}" transform="translate(${coordinates(point)})">
        <title>${html(name)}</title>
        <circle r="${point.stage === null ? 6 : 9}"/>
        ${point.stage === null ? '' : `<text y=".5" text-anchor="middle" dominant-baseline="central" aria-hidden="true">${point.stage}</text>`}
      </g>`
    }).join('')}
  </svg>`
}

export function chartsView(sessions: Session[], filters: ChartFilters): string {
  const now = new Date()
  const cutoff = filters.axis === 'date' && filters.dateRange !== 'all' ? dateCutoff(now, filters.dateRange) : null
  let visible = sessions.map((session, index) => ({ session, sessionNumber: index + 1, time: Date.parse(session.ended) }))
  if (cutoff !== null) visible = visible.filter(({ time }) => time >= cutoff && time <= now.getTime())
  if (filters.axis === 'session' && filters.sessionRange !== 'all') visible = visible.slice(-Number(filters.sessionRange))
  const first = visible[0]
  const last = visible.at(-1)
  const axis: ChartAxis = filters.axis === 'session'
    ? { mode: 'session', first: first?.sessionNumber ?? 0, last: last?.sessionNumber ?? 0 }
    : { mode: 'date', first: cutoff ?? first?.time ?? 0, last: cutoff === null ? last?.time ?? 0 : now.getTime() }
  const series = new Map<string, Point[]>()
  for (const { session, sessionNumber, time } of visible) {
    for (const exercise of session.exercises) {
      const work = workSets(exercise)
      const load = work[0].load
      if (!load) continue
      const points = series.get(exercise.name) ?? []
      points.push({
        time, sessionNumber, grams: load.grams, tier: exercise.tier, stage: exercise.stage,
        failed: work.some(set => set.status === 'FAIL'),
      })
      series.set(exercise.name, points)
    }
  }

  const options = filters.axis === 'session' ? sessionRanges : dateRanges
  const selected = filters.axis === 'session' ? filters.sessionRange : filters.dateRange
  return `<div class="page-title"><div><h1>Workout charts</h1><p>Work-set weight by workout. Numbers inside points show the stage.</p></div></div>
    <div class="filter-row chart-filters">
      <fieldset class="chart-axis-picker">
        <legend>Horizontal axis</legend>
        <div class="chart-axis-options">
          <label><input id="chart-axis-session" type="radio" name="chart-axis" value="session" ${filters.axis === 'session' ? 'checked' : ''}><span>Session number</span></label>
          <label><input id="chart-axis-date" type="radio" name="chart-axis" value="date" ${filters.axis === 'date' ? 'checked' : ''}><span>Calendar date</span></label>
        </div>
      </fieldset>
      <label>Range <select id="chart-range">
        ${options.map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label>
    </div>
    <ul class="chart-legend" aria-label="Chart legend">
      <li><i class="trace t1"></i>T1</li><li><i class="trace t2"></i>T2</li><li><i class="trace t3"></i>T3</li>
      <li><i class="chart-result complete"></i>Complete</li><li><i class="chart-result fail"></i>Fail</li>
    </ul>
    <div class="chart-layout">${[...exercises].map(([name, { equipment, tiers: exerciseTiers }]) => {
      const points = series.get(name) ?? []
      const weights = tiers.filter(tier => exerciseTiers.has(tier)).map(tier => {
        const latest = points.findLast(point => point.tier === tier)
        const label = tier === 'T3' ? 'Latest' : `${tier} latest`
        return `<div data-tier="${tier}"><dt class="trace ${tier.toLowerCase()}">${label}</dt><dd>${latest ? loadLabel(latest.grams, equipment) : '—'}</dd></div>`
      }).join('')
      return `<section class="panel chart-card">
        <div class="chart-heading"><h2>${html(name)}</h2>${points.length ? `<dl class="chart-latest" aria-label="Latest weights">${weights}</dl>` : ''}</div>
        ${points.length ? chart(name, equipment === 'dumbbells', points, axis) : `<p>${sessions.length ? 'No workouts in this range.' : 'No workouts logged yet.'}</p>`}
      </section>`
    }).join('')}</div>`
}
