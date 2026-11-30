<script setup lang="ts">
import { t } from './messages.ts'
import { computed, inject, ref, useId, watch } from 'vue'
import type { PropType } from 'vue'
import { numberFormatter } from '../../lib/i18n.ts'
import Markdown from '../../components/Markdown.vue'
import CodeTutor from '../../components/CodeTutor.vue'
import MlPlotLayout from '../MlPlotLayout.vue'
import { UiButton, UiCard, UiRange, UiTag } from '../../components/ui/index.ts'
import { BLOCK_CONTEXT } from '../vue-block.ts'
import { OFFSET_RANGE, OFFSET_STEP, PLANE, evaluateBoundary } from './classifier.ts'
import type { Boundary, ClassifierModel } from './classifier.ts'
import type { BlockMode, GradeResult } from '../types.ts'

const props = defineProps({
  config: {
    type: Object as PropType<{
      instruction: string; xLabel: string; yLabel: string; negativeLabel: string; positiveLabel: string
      model: ClassifierModel; initial: Boundary; targetAccuracy?: number
    }>,
    required: true,
  },
  mode: { type: String as PropType<BlockMode>, default: 'visualization' },
  answer: { type: Object as PropType<Boundary>, default: null },
  result: { type: Object as PropType<GradeResult>, default: null },
})
const ctx = inject(BLOCK_CONTEXT, null)
const uid = `boundary-${useId()}`
const isExercise = computed(() => props.mode === 'exercise')
const locked = computed(() => isExercise.value && !!props.result)

const saved = (answer: Boundary | null) => Number.isFinite(answer?.angle) && Number.isFinite(answer?.offset)
const boundary = ref<Boundary>(isExercise.value && saved(props.answer) ? { ...props.answer } : { ...props.config.initial })
const touched = ref(isExercise.value && saved(props.answer))
watch(() => props.config, (config) => {
  boundary.value = { ...config.initial }
  touched.value = false
})
watch(boundary, (value) => {
  if (isExercise.value && touched.value) ctx?.answer({ ...value }, { complete: true })
}, { deep: true })

const points = computed(() => props.config.model.points)
const result = computed(() => evaluateBoundary(points.value, boundary.value))
const target = computed(() => props.config.targetAccuracy ?? 1)
const solved = computed(() => result.value.accuracy + 1e-9 >= target.value)
const percent = numberFormatter({ style: 'percent', maximumFractionDigits: 1 })
const fixed2 = numberFormatter({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fixed1 = numberFormatter({ minimumFractionDigits: 1, maximumFractionDigits: 1 })

const W = 640
const H = 420
const LEFT = 28
const TOP = 10
const PLOT_WIDTH = W - LEFT - 12
const PLOT_HEIGHT = H - TOP - 26
const ticks = [0, 2, 4, 6, 8, 10]
const X = (u: number) => LEFT + u / PLANE * PLOT_WIDTH
const Y = (v: number) => TOP + PLOT_HEIGHT - v / PLANE * PLOT_HEIGHT
const at = (u: number, v: number) => `${X(u).toFixed(1)},${Y(v).toFixed(1)}`

function geometry({ angle, offset }: Boundary) {
  const t = angle * Math.PI / 180
  const nx = Math.cos(t)
  const ny = Math.sin(t)
  const px = offset * nx
  const py = offset * ny
  const dx = -ny
  const dy = nx
  const L = 40
  const half = (sign: number) => [
    at(px + L * dx, py + L * dy), at(px - L * dx, py - L * dy),
    at(px - L * dx + sign * L * nx, py - L * dy + sign * L * ny), at(px + L * dx + sign * L * nx, py + L * dy + sign * L * ny),
  ].join(' ')
  // The arrow starts where the boundary passes closest to the middle of the plane.
  const along = (PLANE / 2 - px) * dx + (PLANE / 2 - py) * dy
  const cx = px + along * dx
  const cy = py + along * dy
  return {
    line: { x1: X(px + L * dx), y1: Y(py + L * dy), x2: X(px - L * dx), y2: Y(py - L * dy) },
    positive: half(1),
    negative: half(-1),
    arrow: { x1: X(cx), y1: Y(cy), x2: X(cx + 1.2 * nx), y2: Y(cy + 1.2 * ny) },
    weights: [nx, ny],
  }
}

const shape = computed(() => geometry(boundary.value))
const best = computed(() => (locked.value && props.result?.verdict !== 'correct' ? geometry(props.config.model.best) : null))
const wrong = computed(() => new Set(result.value.wrong))

const tip = computed(() => {
  const { falsePositives, falseNegatives, total } = result.value
  const { negativeLabel, positiveLabel } = props.config
  if (solved.value) return isExercise.value ? t('The goal is met. Check your answer.') : t('Every point is on the correct side. Learning algorithms such as logistic regression find these weights and the bias themselves.')
  if (falsePositives + falseNegatives > total / 2) return t('More than half of the points are wrong. The arrow probably points to the wrong side: turn the boundary by about 180°.')
  if (!falseNegatives) return t('Some “{0}” points fall on the “{1}” side. Shift the boundary past them.', [negativeLabel, positiveLabel])
  if (!falsePositives) return t('Some “{0}” points fall on the “{1}” side. Shift the boundary past them.', [positiveLabel, negativeLabel])
  return t('There are errors on both sides, so shifting alone will not help. Change the angle until the line runs between the groups.')
})

function set(key: keyof Boundary, value: number) {
  if (locked.value) return
  touched.value = true
  boundary.value = { ...boundary.value, [key]: value }
}
function reset() {
  if (locked.value) return
  boundary.value = { ...props.config.initial }
}
</script>

<template>
  <section class="boundary" :aria-label="t('Decision boundary')">
    <Markdown v-if="config.instruction" class="instruction" :src="config.instruction" />
    <MlPlotLayout>
      <template #plot>
        <UiCard class="ml-card">
          <figure class="plot">
            <ul class="ml-legend" :aria-label="t('Legend')">
              <li><span class="key neg" aria-hidden="true" />{{ config.negativeLabel }}</li>
              <li><span class="key pos" aria-hidden="true" />{{ config.positiveLabel }}</li>
              <li><span class="key err" aria-hidden="true" />{{ t('misclassified') }}</li>
            </ul>
            <span class="axis-label y-label">{{ config.yLabel }}</span>
            <svg
              :viewBox="`0 0 ${W} ${H}`"
              role="img"
              :aria-label="t('Scatter plot of {0} against {1}. {2} of {3} points are on the correct side.', [config.yLabel, config.xLabel, result.correct, result.total])"
            >
              <defs>
                <clipPath :id="`${uid}-clip`"><rect :x="LEFT" :y="TOP" :width="PLOT_WIDTH" :height="PLOT_HEIGHT" /></clipPath>
                <marker :id="`${uid}-arrow`" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" class="arrow-head" />
                </marker>
              </defs>
              <rect class="frame" :x="LEFT" :y="TOP" :width="PLOT_WIDTH" :height="PLOT_HEIGHT" />
              <g :clip-path="`url(#${uid}-clip)`">
                <polygon class="region pos" :points="shape.positive" />
                <polygon class="region neg" :points="shape.negative" />
                <g v-for="tick in ticks" :key="tick">
                  <line class="gridline" :x1="X(tick)" :x2="X(tick)" :y1="Y(0)" :y2="Y(10)" />
                  <line class="gridline" :x1="X(0)" :x2="X(10)" :y1="Y(tick)" :y2="Y(tick)" />
                </g>
                <line v-if="best" class="best" v-bind="best.line" />
                <line class="line" v-bind="shape.line" />
                <line class="normal" v-bind="shape.arrow" :marker-end="`url(#${uid}-arrow)`" />
              </g>
              <g v-for="tick in ticks" :key="tick" class="tick" aria-hidden="true">
                <text :x="X(tick)" :y="Y(0) + 20" text-anchor="middle">{{ tick }}</text>
                <text :x="LEFT - 7" :y="Y(tick)" dominant-baseline="middle" text-anchor="end">{{ tick }}</text>
              </g>
              <g v-for="(p, i) in points" :key="i">
                <circle v-if="wrong.has(i)" class="ring" :cx="X(p.u)" :cy="Y(p.v)" r="11" />
                <circle v-if="p.label === 0" class="dot neg" :cx="X(p.u)" :cy="Y(p.v)" r="6" />
                <rect v-else class="dot pos" :x="X(p.u) - 6" :y="Y(p.v) - 6" width="12" height="12" rx="2" />
              </g>
            </svg>
            <figcaption class="axis-label x-label">{{ config.xLabel }}</figcaption>
          </figure>
        </UiCard>
      </template>
      <template #controls>
        <UiCard class="ml-card score" :class="{ solved }">
          <div class="score-head">
            <div>
              <span class="label">{{ t('Accuracy') }}</span>
              <output aria-live="off">{{ percent(result.accuracy) }}</output>
              <span class="muted">{{ t('{0} of {1} wrong', [result.total - result.correct, result.total]) }}</span>
            </div>
            <UiTag v-if="isExercise || config.model.best.accuracy === 1">{{ t('Goal: {0}', [percent(target)]) }}</UiTag>
          </div>
          <div class="score-strip" aria-hidden="true">
            <span v-for="(point, index) in points" :key="index" :class="[point.label ? 'pos' : 'neg', { error: wrong.has(index) }]" />
          </div>
        </UiCard>
        <UiCard class="ml-card controls">
          <label class="ml-slider">
            <span>{{ t('Boundary angle') }} <strong aria-hidden="true">{{ boundary.angle }}°</strong></span>
            <UiRange :min="0" :max="359" :step="1" :model-value="boundary.angle" :disabled="locked" :aria-valuetext="`${boundary.angle}°`" @update:model-value="set('angle', $event)" />
          </label>
          <label class="ml-slider">
            <span>{{ t('Offset (bias)') }} <strong aria-hidden="true">{{ fixed1(boundary.offset) }}</strong></span>
            <UiRange :min="OFFSET_RANGE[0]" :max="OFFSET_RANGE[1]" :step="OFFSET_STEP" :model-value="boundary.offset" :disabled="locked" :aria-valuetext="fixed1(boundary.offset)" @update:model-value="set('offset', $event)" />
          </label>
          <p class="ml-readout formula">
            {{ t('“{0}” when {1}·x₁ + {2}·x₂ > {3}', [config.positiveLabel, fixed2(shape.weights[0]), fixed2(shape.weights[1]), fixed1(boundary.offset)]) }}
            <span class="muted">{{ t('x₁, x₂: features scaled to 0–10') }}</span>
          </p>
          <UiButton variant="ghost" size="sm" :disabled="locked" @click="reset">{{ t('Start over') }}</UiButton>
        </UiCard>
        <div v-if="!locked" aria-live="polite"><CodeTutor :message="tip" /></div>
        <CodeTutor v-else-if="best" :message="t('The dashed line shows a boundary that reaches the goal.')" />
      </template>
    </MlPlotLayout>
  </section>
</template>

<style scoped>
.boundary {
  --class-negative: var(--color-accent);
  --class-positive: var(--flame);
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.instruction { color: var(--text-2); }
.plot {
  margin: 0;
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.plot svg { width: 100%; display: block; }
.key {
  width: var(--space-3);
  height: var(--space-3);
  display: inline-block;
}
.key.neg, .score-strip .neg { background: var(--class-negative); }
.key.pos, .score-strip .pos { background: var(--class-positive); }
.key.neg, .key.err { border-radius: var(--radius-pill); }
.key.pos { border-radius: var(--radius-xs); }
.key.err { border: var(--border-width) solid var(--color-danger); }
.frame { fill: var(--bg-deep); stroke: var(--border); }
.gridline { stroke: var(--border); }
.tick { fill: var(--muted); font: var(--text-xs) var(--mono); }
.region.pos { fill: var(--class-positive); opacity: 0.12; }
.region.neg { fill: var(--class-negative); opacity: 0.10; }
.line { stroke: var(--text); stroke-width: 3; stroke-dasharray: 8 5; }
.best { stroke: var(--color-success-ink); stroke-width: 2.5; stroke-dasharray: 3 5; }
.normal { stroke: var(--class-positive); stroke-width: 3; }
.arrow-head, .dot.pos { fill: var(--class-positive); }
.dot.neg { fill: var(--class-negative); }
.dot { stroke: var(--bg-deep); stroke-width: 2; }
.ring { fill: none; stroke: var(--color-danger); stroke-width: 2.5; }
.axis-label {
  color: var(--muted);
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
}
.y-label { padding-inline-start: 4.4%; }
.x-label { padding-inline-end: 2%; text-align: end; }
.score.solved { border-color: var(--color-success-border); }
.score-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.score-head > div { display: grid; }
.score output {
  font: var(--weight-bold) clamp(var(--text-xl), 4cqi, 2.25rem) var(--mono);
}
.score-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(8px, 1fr)); gap: var(--space-1); }
.score-strip > span {
  height: var(--space-3);
  border-radius: var(--radius-xs);
}
.score-strip .error { background: var(--color-danger); }
.formula { display: grid; gap: var(--space-1); margin: 0; }
.formula .muted { font-family: var(--font); font-size: var(--text-xs); }
@container (max-width: 739px) {
  .controls { order: -1; }
  .tick { font-size: 18px; }
}
</style>
