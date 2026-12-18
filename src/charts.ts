import { routineIds, routines, tiers, workSets, type Session, type Stage, type Tier } from './program.js'
import { dateTime, html, kg, loadLabel, shortDate } from './views.js'

type Point = { time: number; grams: number; tier: Tier; stage: Stage | null; failed: boolean }
const exercises = new Map(routineIds.flatMap(id => tiers.map(tier => {
  const { name, equipment } = routines[id][tier]
  return [name, equipment] as const
})))

const graph = { left: 62, right: 400, top: 18, bottom: 167 }
const day = 86_400_000
const tickDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function weightStep(range: number): number {
  const rough = Math.max(250, range / 4)
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 2.5, 5, 10].find(step => step * magnitude >= rough) ?? 10) * magnitude
}

function chart(name: string, perHand: boolean, points: Point[]): string {
  const first = points[0].time
  const last = points.at(-1)!.time
  const span = last - first
  const dailyTicks = span >= 2 * day
  const dateTicks = first === last ? [first] : dailyTicks ? [first, first + span / 2, last] : [first, last]
  const minWeight = points.reduce((min, point) => Math.min(min, point.grams), Infinity)
  const maxWeight = points.reduce((max, point) => Math.max(max, point.grams), 0)
  const step = weightStep(maxWeight - minWeight)
  const low = Math.max(0, Math.floor(minWeight / step) * step - step)
  const high = Math.ceil(maxWeight / step) * step + step
  const yTicks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step)
  const x = (time: number) => span ? graph.left + (time - first) / span * (graph.right - graph.left) : (graph.left + graph.right) / 2
  const y = (grams: number) => graph.bottom - (grams - low) / (high - low) * (graph.bottom - graph.top)
  const coordinates = (point: Point) => `${x(point.time)},${y(point.grams)}`
  const axisTitle = perHand ? 'Weight (kg per dumbbell)' : 'Weight (kg)'
  const timeFormat = dailyTicks && new Date(first).getFullYear() === new Date(last).getFullYear()
    ? tickDate : dailyTicks || !span ? shortDate : dateTime

  return `<svg class="progress-chart" viewBox="0 0 420 224" role="group" aria-label="${html(name)} weight over time">
    <g aria-hidden="true">
      ${yTicks.map(tick => `<line class="chart-grid" x1="${graph.left}" x2="${graph.right}" y1="${y(tick)}" y2="${y(tick)}"/>
        <text x="${graph.left - 8}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${kg(tick)}</text>`).join('')}
      <path class="chart-axis" d="M${graph.left} ${graph.top}V${graph.bottom}H${graph.right}"/>
      ${dateTicks.map((tick, index) => `<text x="${x(tick)}" y="${graph.bottom + 22}" text-anchor="${span && index === 0 ? 'start' : span && index === dateTicks.length - 1 ? 'end' : 'middle'}">${html(timeFormat.format(tick))}</text>`).join('')}
      <text x="${(graph.left + graph.right) / 2}" y="216" text-anchor="middle">Date</text>
      <text transform="translate(14 ${(graph.top + graph.bottom) / 2}) rotate(-90)" text-anchor="middle">${axisTitle}</text>
      ${tiers.map(tier => {
        const trace = points.filter(point => point.tier === tier)
        return trace.length > 1
          ? `<polyline class="trace ${tier.toLowerCase()}" points="${trace.map(coordinates).join(' ')}"/>`
          : ''
      }).join('')}
    </g>
    ${points.map(point => {
      const result = point.failed ? 'FAIL' : 'COMPLETE'
      const name = `${dateTime.format(point.time)} · ${point.tier}${point.stage === null ? '' : ` Stage ${point.stage}`} · ${kg(point.grams)} kg${perHand ? ' per dumbbell' : ''} · ${result}`
      return `<g class="chart-point ${point.failed ? 'fail' : 'complete'}" tabindex="0" role="img" aria-label="${html(name)}" transform="translate(${coordinates(point)})">
        <title>${html(name)}</title>
        <circle r="${point.stage === null ? 6 : 9}"/>
        ${point.stage === null ? '' : `<text y=".5" text-anchor="middle" dominant-baseline="central" aria-hidden="true">${point.stage}</text>`}
      </g>`
    }).join('')}
  </svg>`
}

export function chartsView(sessions: Session[]): string {
  const series = new Map<string, Point[]>()
  for (const session of sessions) {
    for (const exercise of session.exercises) {
      const work = workSets(exercise)
      const load = work[0].load
      if (!load) continue
      const points = series.get(exercise.name) ?? []
      points.push({
        time: Date.parse(session.ended), grams: load.grams, tier: exercise.tier, stage: exercise.stage,
        failed: work.some(set => set.status === 'FAIL'),
      })
      series.set(exercise.name, points)
    }
  }

  return `<div class="page-title"><div><h1>Workout charts</h1><p>Work-set weight over time. Numbers inside points show the stage.</p></div></div>
    <ul class="chart-legend" aria-label="Chart legend">
      <li><i class="trace t1"></i>T1</li><li><i class="trace t2"></i>T2</li><li><i class="trace t3"></i>T3</li>
      <li><i class="chart-result complete"></i>Complete</li><li><i class="chart-result fail"></i>Fail</li>
    </ul>
    <div class="chart-layout">${[...exercises].map(([name, equipment]) => {
      const points = series.get(name)?.sort((a, b) => a.time - b.time)
      const latest = points?.at(-1)
      return `<section class="panel chart-card">
        <div class="chart-heading"><h2>${html(name)}</h2>${latest ? `<small>Latest ${loadLabel(latest.grams, equipment)}</small>` : ''}</div>
        ${points?.length ? chart(name, equipment === 'dumbbells', points) : '<p>No workouts logged yet.</p>'}
      </section>`
    }).join('')}</div>`
}
