import ConfusionMatrix from './ConfusionMatrix.vue'
import { buildThresholdModel, evaluateThreshold, initialThreshold, meets, snap, solution } from './threshold.ts'
import { hasText } from '../helpers.ts'
import type { BlockDefinition } from '../types.ts'
import { vueBlock } from '../vue-block.ts'
import { catalogs } from './messages.ts'
import { spec } from './spec.ts'

/** How far below a requirement (in metric points) still counts as "almost". */
const ALMOST = 0.05
const rate = (value: unknown) => {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 1 ? number : null
}

export const block: BlockDefinition = {
  ...spec,
  mount: vueBlock(ConfusionMatrix),
  locales: catalogs,
  lessonLayout: 'wide',

  normalize(data, stored) {
    const exercise = stored?.mode === 'exercise'
    if (!hasText(data.positiveLabel) || !hasText(data.negativeLabel)) return null
    if (!exercise && !hasText(data.instruction)) return null
    const model = buildThresholdModel(data)
    if (!model) return null
    const base = {
      type: spec.id,
      instruction: hasText(data.instruction) ? data.instruction : '',
      positiveLabel: data.positiveLabel.trim(),
      negativeLabel: data.negativeLabel.trim(),
      ...model,
    }
    if (!exercise) return { ...base, threshold: initialThreshold(model, Number(data.threshold)) }
    const goal = { minRecall: rate(data.minRecall), minPrecision: rate(data.minPrecision) }
    if (goal.minRecall === null || goal.minPrecision === null || goal.minRecall + goal.minPrecision === 0) return null
    if (solution(model, goal) === null) return null
    const threshold = initialThreshold(model, Number(data.threshold), goal)
    return threshold === null ? null : { ...base, ...goal, threshold }
  },

  describe(data) {
    const goal = data.minRecall !== undefined
      ? `\nRequirement: recall at least ${Math.round(data.minRecall * 100)}% and precision at least ${Math.round(data.minPrecision * 100)}%.`
      : ''
    return `Decision threshold and confusion matrix. Scores at or above the threshold count as "${data.positiveLabel}".${data.instruction ? `\n${data.instruction}` : ''}${goal}\nScores of real "${data.positiveLabel}": ${JSON.stringify(data.positives)}\nScores of real "${data.negativeLabel}": ${JSON.stringify(data.negatives)}`
  },

  /** The answer is the threshold the learner set: { threshold }. */
  grade(data, answer, ctx) {
    const value = Number((answer as any)?.threshold)
    if (!Number.isFinite(value)) return { verdict: 'wrong', score: 0 }
    const threshold = snap(value)
    const { recall, precision } = evaluateThreshold(data, threshold)
    const percent = (v: number) => ctx.formatNumber(v, { style: 'percent', maximumFractionDigits: 1 })
    const feedback = ctx.t('At threshold {0}: recall {1}, precision {2}.', [ctx.formatNumber(threshold, { minimumFractionDigits: 2 }), percent(recall), percent(precision)])
    if (meets(data, threshold, data)) return { verdict: 'correct', score: 1, feedback }
    return { verdict: meets(data, threshold, data, ALMOST) ? 'almost' : 'wrong', score: meets(data, threshold, data, ALMOST) ? 0.5 : 0, feedback }
  },
}
