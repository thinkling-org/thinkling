// A linear classifier the learner sets by hand: a boundary line given by its angle and offset.
// Points are scaled to a 0–10 plane so the angle means the same on screen and in the maths.

export interface LabeledPoint { x: number; y: number; label: 0 | 1 }
export interface PlanePoint extends LabeledPoint { u: number; v: number }
export interface Boundary { angle: number; offset: number }

/** Side length of the scaled plane. */
export const PLANE = 10
/** Offset slider range: the projection of the 0–10 plane on any direction fits in ±15. */
export const OFFSET_RANGE = [-15, 15] as const
export const OFFSET_STEP = 0.1

const round = (value: number, step: number) => Math.round(value / step) * step

export function sideOf(point: { u: number; v: number }, { angle, offset }: Boundary) {
  const t = angle * Math.PI / 180
  return point.u * Math.cos(t) + point.v * Math.sin(t) - offset
}

/** Points with a positive side value are predicted as class 1. */
export function evaluateBoundary(points: readonly PlanePoint[], boundary: Boundary) {
  const wrong: number[] = []
  let falsePositives = 0
  let falseNegatives = 0
  points.forEach((point, index) => {
    const predicted = sideOf(point, boundary) > 0 ? 1 : 0
    if (predicted === point.label) return
    wrong.push(index)
    if (predicted === 1) falsePositives++
    else falseNegatives++
  })
  const correct = points.length - wrong.length
  return { wrong, correct, total: points.length, accuracy: correct / points.length, falsePositives, falseNegatives }
}

/** The best boundary the sliders can reach (whole degrees, offsets in OFFSET_STEP). */
export function bestBoundary(points: readonly PlanePoint[]): Boundary & { accuracy: number } {
  let best = { angle: 90, offset: PLANE / 2, accuracy: -1 }
  for (let angle = 0; angle < 360; angle++) {
    const t = angle * Math.PI / 180
    const projected = points.map((p) => p.u * Math.cos(t) + p.v * Math.sin(t)).sort((a, b) => a - b)
    const cuts = [projected[0] - 1, ...projected.map((value, i) => (value + (projected[i + 1] ?? value + 2)) / 2)]
    for (const cut of cuts) {
      const offset = Math.min(OFFSET_RANGE[1], Math.max(OFFSET_RANGE[0], round(cut, OFFSET_STEP)))
      const { accuracy } = evaluateBoundary(points, { angle, offset })
      if (accuracy > best.accuracy + 1e-9) best = { angle, offset, accuracy }
    }
  }
  return best
}

export function buildClassifierModel(points: unknown) {
  if (!Array.isArray(points) || points.length < 6 || points.length > 60) return null
  const valid = points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y) && (p?.label === 0 || p?.label === 1))
  if (!valid) return null
  const counts = [0, 1].map((label) => points.filter((p) => p.label === label).length)
  if (counts.some((count) => count < 2)) return null

  const span = (values: number[]) => {
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = (max - min || Math.abs(max) || 1) * 0.08
    return [min - pad, max + pad] as const
  }
  const xRange = span(points.map((p) => p.x))
  const yRange = span(points.map((p) => p.y))
  const scaled: PlanePoint[] = points.map(({ x, y, label }) => ({
    x, y, label,
    u: (x - xRange[0]) / (xRange[1] - xRange[0]) * PLANE,
    v: (y - yRange[0]) / (yRange[1] - yRange[0]) * PLANE,
  }))
  return { points: scaled, xRange, yRange, best: bestBoundary(scaled) }
}

export type ClassifierModel = NonNullable<ReturnType<typeof buildClassifierModel>>

/** Where the sliders start: a level line through the middle, or a vertical one if that already solves the task. */
export function initialBoundary(model: ClassifierModel, target = 1.01): Boundary {
  const candidates: Boundary[] = [{ angle: 90, offset: PLANE / 2 }, { angle: 0, offset: PLANE / 2 }, { angle: 270, offset: -PLANE / 2 }]
  return candidates.find((b) => evaluateBoundary(model.points, b).accuracy < target) ?? candidates[0]
}
