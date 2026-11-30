// Gradient descent on a one-parameter quadratic loss L(w) = a·(w − m)² + c.
// Each step w ← w − η·2a(w − m) multiplies the distance to the minimum by f = 1 − 2aη,
// so the slider positions k give η = k / (100a) and f = 1 − k/50: position 50 reaches the
// minimum in one step, 100 bounces forever and anything above diverges.

export type Regime = 'slow' | 'exact' | 'oscillate' | 'bounce' | 'diverge'
export type StepKind = 'closer' | 'over' | 'away'
export type DescentGoal = 'converge' | 'oscillate' | 'diverge'

export const GOALS: readonly DescentGoal[] = ['converge', 'oscillate', 'diverge']
export const RATE_POSITIONS = 125
/** Default number of steps for the visualization. */
export const MAX_STEPS = 15
/** "At the minimum" means within 1% of the starting distance. */
const TOLERANCE = 0.01

export interface DescentModel {
  curvature: number
  minimum: number
  floor: number
  start: number
}

export const loss = ({ curvature, minimum, floor }: DescentModel, w: number) => curvature * (w - minimum) ** 2 + floor
export const gradient = ({ curvature, minimum }: DescentModel, w: number) => 2 * curvature * (w - minimum)
export const rateAt = ({ curvature }: DescentModel, position: number) => position / (100 * curvature)
export const positionOf = ({ curvature }: DescentModel, rate: number) =>
  Math.min(RATE_POSITIONS, Math.max(1, Math.round(rate * 100 * curvature)))

export function regime(position: number): Regime {
  if (position < 50) return 'slow'
  if (position === 50) return 'exact'
  if (position < 100) return 'oscillate'
  return position === 100 ? 'bounce' : 'diverge'
}

/** Steps until the parameter is within 1% of its starting distance from the minimum; Infinity if never. */
export function stepsToMinimum(position: number) {
  const factor = Math.abs(1 - position / 50)
  if (factor >= 1) return Infinity
  if (factor === 0) return 1
  return Math.ceil(Math.log(TOLERANCE) / Math.log(factor))
}

export function step(model: DescentModel, w: number, position: number) {
  return w - rateAt(model, position) * gradient(model, w)
}

export function stepKind(model: DescentModel, from: number, to: number): StepKind {
  const before = from - model.minimum
  const after = to - model.minimum
  if (Math.abs(after) < 1e-12 * Math.max(1, Math.abs(model.minimum))) return 'closer'
  if (Math.abs(after) > Math.abs(before) * (1 + 1e-9)) return 'away'
  return before * after < 0 ? 'over' : 'closer'
}

/** Whether the run is over: at the minimum, too far away to draw, or out of steps. */
export function finished(model: DescentModel, history: readonly number[], maxSteps = MAX_STEPS) {
  const distance = Math.abs(history.at(-1) - model.minimum)
  const initial = Math.abs(model.start - model.minimum)
  return distance <= initial * TOLERANCE || distance > initial * 4 || history.length - 1 >= maxSteps
}

export function atMinimum(model: DescentModel, w: number) {
  return Math.abs(w - model.minimum) <= Math.abs(model.start - model.minimum) * TOLERANCE
}

export function buildDescentModel({ curvature, minimum, floor, start }: Record<string, unknown>): DescentModel | null {
  const values = [curvature, minimum, floor, start].map(Number)
  if (!values.every(Number.isFinite)) return null
  const [a, m, c, w0] = values
  if (a <= 0 || a > 1e6 || Math.abs(m) > 1e9 || Math.abs(c) > 1e12 || Math.abs(w0 - m) < 1e-9 || Math.abs(w0 - m) > 1e9) return null
  return { curvature: a, minimum: m, floor: c, start: w0 }
}

/** Does the learning rate at this slider position meet the goal? "almost" is one regime off. */
export function judge(goal: DescentGoal, position: number, maxSteps: number): 'correct' | 'almost' | 'wrong' {
  const kind = regime(position)
  if (goal === 'converge') {
    const steps = stepsToMinimum(position)
    return steps <= maxSteps ? 'correct' : steps <= 2 * maxSteps ? 'almost' : 'wrong'
  }
  if (goal === kind) return 'correct'
  return kind === 'bounce' ? 'almost' : 'wrong'
}

/** A slider start that does not already meet the goal: a tiny learning rate. */
export function initialPosition(goal: DescentGoal, maxSteps: number) {
  return [2, 1].find((position) => judge(goal, position, maxSteps) !== 'correct') ?? 1
}
