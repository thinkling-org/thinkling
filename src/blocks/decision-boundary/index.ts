import DecisionBoundary from './DecisionBoundary.vue'
import { buildClassifierModel, evaluateBoundary, initialBoundary } from './classifier.ts'
import { hasText } from '../helpers.ts'
import type { BlockDefinition } from '../types.ts'
import { vueBlock } from '../vue-block.ts'
import { catalogs } from './messages.ts'
import { spec } from './spec.ts'

/** How far below the target accuracy still counts as "almost". */
const ALMOST = 0.1

export const block: BlockDefinition = {
  ...spec,
  mount: vueBlock(DecisionBoundary),
  locales: catalogs,
  lessonLayout: 'wide',

  normalize(data, stored) {
    const exercise = stored?.mode === 'exercise'
    const { instruction, xLabel, yLabel, negativeLabel, positiveLabel, points } = data
    if (![xLabel, yLabel, negativeLabel, positiveLabel].every(hasText)) return null
    if (!exercise && !hasText(instruction)) return null
    const model = buildClassifierModel(points)
    if (!model) return null
    const base = { type: spec.id, instruction: hasText(instruction) ? instruction : '', xLabel, yLabel, negativeLabel, positiveLabel, points, model }
    if (!exercise) return { ...base, initial: initialBoundary(model) }
    const target = Number(data.targetAccuracy)
    // A target no line reaches would make the task impossible.
    if (!(target >= 0.5 && target <= 1) || model.best.accuracy + 1e-9 < target) return null
    return { ...base, targetAccuracy: target, initial: initialBoundary(model, target) }
  },

  describe(data) {
    const rows = data.points.map((p) => `[${p.x}, ${p.y}, ${p.label}]`).join(', ')
    const goal = data.targetAccuracy ? `\nGoal: at least ${Math.round(data.targetAccuracy * 100)}% of points on the correct side.` : ''
    return `Linear decision boundary. Features: x = ${data.xLabel}, y = ${data.yLabel}. Class 0 = ${data.negativeLabel}, class 1 = ${data.positiveLabel}. The best reachable accuracy is ${Math.round(data.model.best.accuracy * 100)}%.${data.instruction ? `\n${data.instruction}` : ''}${goal}\n[x, y, label] points: ${rows}`
  },

  /** The answer is the boundary the learner set: { angle, offset } on the scaled plane. */
  grade(data, answer, ctx) {
    const angle = Number((answer as any)?.angle)
    const offset = Number((answer as any)?.offset)
    const result = Number.isFinite(angle) && Number.isFinite(offset)
      ? evaluateBoundary(data.model.points, { angle, offset })
      : { correct: 0, total: data.points.length, accuracy: 0 }
    const feedback = ctx.t('{0} of {1} points are on the correct side.', [result.correct, result.total])
    if (result.accuracy + 1e-9 >= data.targetAccuracy) return { verdict: 'correct', score: 1, feedback }
    const score = Math.min(0.99, result.accuracy / data.targetAccuracy)
    return { verdict: result.accuracy + 1e-9 >= data.targetAccuracy - ALMOST ? 'almost' : 'wrong', score, feedback }
  },
}
