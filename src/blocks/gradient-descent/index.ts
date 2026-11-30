import GradientDescent from './GradientDescent.vue'
import { GOALS, buildDescentModel, judge, initialPosition, positionOf, rateAt, stepsToMinimum } from './descent.ts'
import { regimeText } from './regime-text.ts'
import type { DescentGoal } from './descent.ts'
import { hasText } from '../helpers.ts'
import type { BlockDefinition } from '../types.ts'
import { vueBlock } from '../vue-block.ts'
import { catalogs } from './messages.ts'
import { spec } from './spec.ts'

export const block: BlockDefinition = {
  ...spec,
  mount: vueBlock(GradientDescent),
  locales: catalogs,
  lessonLayout: 'wide',

  normalize(data, stored) {
    const exercise = stored?.mode === 'exercise'
    if (!exercise && !hasText(data.instruction)) return null
    const model = buildDescentModel(data)
    if (!model) return null
    const parameterLabel = hasText(data.parameterLabel) ? data.parameterLabel.trim().slice(0, 12) : 'w'
    const base = { type: spec.id, instruction: hasText(data.instruction) ? data.instruction : '', parameterLabel, ...model }
    if (!exercise) {
      const rate = Number(data.learningRate)
      return { ...base, initialPosition: Number.isFinite(rate) && rate > 0 ? positionOf(model, rate) : 10 }
    }
    const goal = data.goal as DescentGoal
    const maxSteps = Number(data.maxSteps)
    if (!GOALS.includes(goal) || !Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 30) return null
    return { ...base, goal, maxSteps, initialPosition: initialPosition(goal, maxSteps) }
  },

  describe(data) {
    const goals = {
      converge: `Goal: choose a learning rate that reaches the minimum within ${data.maxSteps} steps.`,
      oscillate: 'Goal: choose a learning rate that overshoots on every step but still converges.',
      diverge: 'Goal: choose a learning rate that makes the steps diverge.',
    }
    return `Gradient descent on L(${data.parameterLabel}) = ${data.curvature}·(${data.parameterLabel} − ${data.minimum})² + ${data.floor}, starting at ${data.parameterLabel} = ${data.start}. A learning rate of ${1 / (2 * data.curvature)} reaches the minimum in one step; above ${1 / data.curvature} the steps diverge.${data.instruction ? `\n${data.instruction}` : ''}${data.goal ? `\n${goals[data.goal]}` : ''}`
  },

  /** The answer is the slider position: { position }, with η = position / (100 · curvature). */
  grade(data, answer, ctx) {
    const position = Number((answer as any)?.position)
    if (!Number.isInteger(position) || position < 1) return { verdict: 'wrong', score: 0 }
    const verdict = judge(data.goal, position, data.maxSteps)
    const rate = ctx.formatNumber(rateAt(data, position), { maximumSignificantDigits: 3 })
    const steps = stepsToMinimum(position)
    const feedback = data.goal === 'converge'
      ? Number.isFinite(steps)
        ? ctx.t('With η = {0} the minimum takes {1} steps.', [rate, steps])
        : ctx.t('With η = {0} the steps never settle at the minimum.', [rate])
      : regimeText(ctx.t, position)
    return { verdict, score: verdict === 'correct' ? 1 : verdict === 'almost' ? 0.5 : 0, feedback }
  },
}
