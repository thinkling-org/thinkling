// A classifier's scores and a decision threshold: everything at or above it is predicted positive.
// The threshold moves in steps of 0.01, so grading and the slider agree exactly.

export interface ThresholdModel {
  /** Scores (0–1) the model gave to examples that really are positive. */
  positives: number[]
  /** Scores of examples that really are negative. */
  negatives: number[]
}

export const THRESHOLD_STEP = 0.01
export const snap = (value: number) => Math.min(1, Math.max(0, Math.round(value / THRESHOLD_STEP) * THRESHOLD_STEP))
const EPS = 1e-9

export function evaluateThreshold({ positives, negatives }: ThresholdModel, threshold: number) {
  const tp = positives.filter((score) => score >= threshold - EPS).length
  const fp = negatives.filter((score) => score >= threshold - EPS).length
  const fn = positives.length - tp
  const tn = negatives.length - fp
  const precision = tp + fp ? tp / (tp + fp) : 0
  const recall = tp / positives.length
  const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0
  return { tp, fp, fn, tn, precision, recall, f1, accuracy: (tp + tn) / (positives.length + negatives.length) }
}

export function buildThresholdModel({ positives, negatives }: Record<string, unknown>): ThresholdModel | null {
  const scores = (value: unknown) => Array.isArray(value) && value.length >= 4 && value.length <= 120
    && value.every((score) => Number.isFinite(score) && score >= 0 && score <= 1)
  if (!scores(positives) || !scores(negatives)) return null
  return { positives: [...positives as number[]], negatives: [...negatives as number[]] }
}

export interface ThresholdGoal { minRecall: number; minPrecision: number }

export const meets = (model: ThresholdModel, threshold: number, { minRecall, minPrecision }: ThresholdGoal, slack = 0) => {
  const { recall, precision } = evaluateThreshold(model, threshold)
  return recall + EPS >= minRecall - slack && precision + EPS >= minPrecision - slack
}

/** Every threshold the slider can reach. */
export const thresholds = () => Array.from({ length: 101 }, (_, i) => snap(i * THRESHOLD_STEP))

/** A threshold that meets the goal, or null when none does. */
export const solution = (model: ThresholdModel, goal: ThresholdGoal) => thresholds().find((t) => meets(model, t, goal)) ?? null

/** Where the slider starts: the given threshold, or the nearest one that does not already meet the goal. */
export function initialThreshold(model: ThresholdModel, preferred: number, goal?: ThresholdGoal) {
  const start = snap(Number.isFinite(preferred) ? preferred : 0.5)
  if (!goal || !meets(model, start, goal)) return start
  return [...thresholds()].sort((a, b) => Math.abs(a - start) - Math.abs(b - start)).find((t) => !meets(model, t, goal)) ?? null
}
