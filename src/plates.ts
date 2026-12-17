const colors = ['red', 'green', 'blue', 'yellow', 'grey', 'black'] as const
export type Color = typeof colors[number]
export type Equipment = 'barbell' | 'machine' | 'dumbbells'
export type Plate = { grams: number; color: Color; diameter: 30 | 50; quantity: number }
export type Loading = { grams: number; plates: { grams: number; color: Color; perSide: number }[] }

export const baseGrams: Record<Equipment, number> = { barbell: 17000, machine: 0, dumbbells: 2000 }

export function parseKg(text: string): number | null {
  const match = /^(\d*)(?:\.(\d{1,3})0*)?$/.exec(text.trim())
  if (!match || !(match[1] || match[2])) return null
  const grams = Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'))
  return Number.isSafeInteger(grams) ? grams : null
}

export function parseInventory(csv: string): Plate[] {
  const [header, ...rows] = csv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/)
  if (header !== 'weightKg,diameterMm,color,quantity') {
    throw new Error('plates.csv line 1: expected weightKg,diameterMm,color,quantity.')
  }
  return rows.map((line, index) => {
    const fields = line.split(',').map(field => field.trim())
    const [weight, diameter, color, quantity] = fields
    const error = (message: string): never => {
      throw new Error(`plates.csv line ${index + 2}: ${message}`)
    }
    if (fields.length !== 4) error('expected four comma-separated fields.')
    const grams = parseKg(weight)
    if (grams === null || grams <= 0 || !Number.isSafeInteger(grams * 2)) {
      return error('weightKg must be positive and representable in whole grams.')
    }
    if (diameter !== '30' && diameter !== '50') return error('diameterMm must be 30 or 50.')
    if (!colors.includes(color as Color)) return error(`color must be one of ${colors.join(', ')}.`)
    const count = Number(quantity)
    if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(count)) {
      return error('quantity must be a nonnegative integer.')
    }
    return { grams, diameter: diameter === '30' ? 30 : 50, color: color as Color, quantity: count }
  })
}

type Choice = { groups: number; counts: number[] }

export class PlateCalculator {
  private reachable = new Map<Equipment, { loads: Loading[]; ceiling: number }>()

  constructor(private inventory: Plate[]) {}

  resolve(equipment: Equipment, ceiling: number): Loading | null {
    const base = baseGrams[equipment]
    if (ceiling < base) return null
    let table = this.reachable.get(equipment)
    if (!table || ceiling > table.ceiling) {
      const rows = this.inventory
        .map((plate, order) => ({ ...plate, order }))
        .filter(plate => plate.diameter === (equipment === 'dumbbells' ? 30 : 50))
        .sort((a, b) => b.grams - a.grams)
      const inventoryOrder = rows.map((_, index) => index).sort((a, b) => rows[a].order - rows[b].order)
      const groupSize = equipment === 'dumbbells' ? 4 : 2
      const maximum = rows.reduce((total, plate) => total + plate.grams * 2 * Math.floor(plate.quantity / groupSize), base)
      const capacity = Math.min(maximum, Math.max(ceiling, (table?.ceiling ?? base) * 2, 200_000))
      const options = new Map<number, Choice>([[0, { groups: 0, counts: Array<number>(rows.length).fill(0) }]])
      // Split each bounded inventory entry into bundles, each usable once.
      for (const [index, plate] of rows.entries()) {
        let remaining = Math.min(Math.floor(plate.quantity / groupSize), Math.floor((capacity - base) / (2 * plate.grams)))
        for (let bundle = 1; remaining > 0; bundle *= 2) {
          const count = Math.min(bundle, remaining)
          remaining -= count
          for (const [weight, choice] of [...options]) {
            const next = weight + plate.grams * 2 * count
            if (next > capacity - base) continue
            const counts = [...choice.counts]
            counts[index] += count
            const candidate = { groups: choice.groups + count, counts }
            const previous = options.get(next)
            if (!previous || prefers(candidate, previous, rows, inventoryOrder)) options.set(next, candidate)
          }
        }
      }
      const loads = [...options].sort(([a], [b]) => a - b).map(([grams, choice]) => ({
        grams: grams + base,
        plates: rows.flatMap((plate, index) => choice.counts[index] > 0
          ? [{ grams: plate.grams, color: plate.color, perSide: choice.counts[index] }]
          : []),
      }))
      table = { loads, ceiling: capacity === maximum ? Infinity : capacity }
      this.reachable.set(equipment, table)
    }

    const { loads } = table
    let low = 0
    let high = loads.length
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2)
      if (loads[middle].grams <= ceiling) low = middle
      else high = middle
    }
    return loads[low]
  }
}

function prefers(a: Choice, b: Choice, rows: Plate[], inventoryOrder: number[]): boolean {
  if (a.groups !== b.groups) return a.groups < b.groups
  let weightDifference = 0
  for (const [index, row] of rows.entries()) {
    weightDifference += a.counts[index] - b.counts[index]
    if (rows[index + 1]?.grams !== row.grams) {
      if (weightDifference) return weightDifference > 0
      weightDifference = 0
    }
  }
  const differingRow = inventoryOrder.find(index => a.counts[index] !== b.counts[index])
  return differingRow !== undefined && a.counts[differingRow] > b.counts[differingRow]
}
