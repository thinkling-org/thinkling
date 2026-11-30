<script setup lang="ts">
import { t } from './messages.ts'
import { computed, inject, ref, useId, watch } from 'vue'
import type { PropType } from 'vue'
import { numberFormatter } from '../../lib/i18n.ts'
import Markdown from '../../components/Markdown.vue'
import CodeTutor from '../../components/CodeTutor.vue'
import { UiButton, UiCard, UiRange } from '../../components/ui/index.ts'
import MlPlotLayout from '../MlPlotLayout.vue'
import { BLOCK_CONTEXT } from '../vue-block.ts'
import { RATE_POSITIONS, atMinimum, finished, gradient, loss, rateAt, step, stepKind } from './descent.ts'
import type { DescentGoal, DescentModel, StepKind } from './descent.ts'
import { regimeText } from './regime-text.ts'
import type { BlockMode, GradeResult } from '../types.ts'

const props = defineProps({
  config: {
    type: Object as PropType<DescentModel & {
      instruction: string; parameterLabel: string; initialPosition: number; goal?: DescentGoal; maxSteps?: number
    }>,
    required: true,
  },
  mode: { type: String as PropType<BlockMode>, default: 'visualization' },
  answer: { type: Object as PropType<{ position: number }>, default: null },
  result: { type: Object as PropType<GradeResult>, default: null },
})
const ctx = inject(BLOCK_CONTEXT, null)
const uid = `descent-${useId()}`
const isExercise = computed(() => props.mode === 'exercise')
const locked = computed(() => isExercise.value && !!props.result)

const savedPosition = Number.isInteger(props.answer?.position) ? props.answer.position : null
const position = ref(isExercise.value && savedPosition ? savedPosition : props.config.initialPosition)
const touched = ref(isExercise.value && !!savedPosition)
const history = ref<number[]>([props.config.start])
const predict = ref(!isExercise.value)
const last = ref<{ guess: StepKind; actual: StepKind; from: number; to: number } | null>(null)
const hits = ref(0)
const tries = ref(0)

watch(() => props.config, (config) => {
  position.value = config.initialPosition
  touched.value = false
  restart()
})
watch(position, (value) => {
  if (isExercise.value && touched.value) ctx?.answer({ position: value }, { complete: true })
})

const label = computed(() => props.config.parameterLabel)
const rate = computed(() => rateAt(props.config, position.value))
const current = computed(() => history.value.at(-1))
const done = computed(() => finished(props.config, history.value, props.config.goal === 'converge' ? props.config.maxSteps : undefined))
const converged = computed(() => atMinimum(props.config, current.value))
const next = computed(() => step(props.config, current.value, position.value))
const num = numberFormatter({ maximumSignificantDigits: 4 })
const rateText = computed(() => numberFormatter({ maximumSignificantDigits: 3 })(rate.value))

const W = 640
const H = 440
const LEFT = 68
const RIGHT = W - 20
const TOP = 24
const BOTTOM = H - 43
const BASE = BOTTOM - 22
const ticks = [-1, -0.5, 0, 0.5, 1]
const lossTicks = [0, 0.25, 0.5, 0.75, 1]
const reach = computed(() => Math.abs(props.config.start - props.config.minimum) * 1.5)
const X = (u: number) => LEFT + (u + 1) / 2 * (RIGHT - LEFT)
const Y = (l: number) => BASE - l * (BASE - TOP)
const unit = (w: number) => (w - props.config.minimum) / reach.value
const shownUnit = computed(() => Math.min(1, Math.max(-1, unit(current.value))))
const point = (u: number) => ({ x: X(u), y: Y(u ** 2) })
const tickLoss = (fraction: number) => props.config.floor + props.config.curvature * reach.value ** 2 * fraction

const curve = Array.from({ length: 61 }, (_, i) => {
  const { x, y } = point(i / 30 - 1)
  return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
}).join(' ')
const steps = computed(() => history.value.slice(1).map((w, i) => ({ from: point(unit(history.value[i])), to: point(unit(w)) })))
const offChart = computed(() => Math.abs(unit(current.value)) > 1)
const ball = computed(() => point(shownUnit.value))
const tangent = computed(() => {
  const u = shownUnit.value
  const d = 0.27
  return { x1: X(u - d), y1: Y(u ** 2 - 2 * u * d), x2: X(u + d), y2: Y(u ** 2 + 2 * u * d) }
})

const goalText = computed(() => {
  if (props.config.goal === 'converge') return t('Goal: reach the minimum within {0} steps.', [props.config.maxSteps])
  if (props.config.goal === 'oscillate') return t('Goal: overshoot on every step but still converge.')
  return t('Goal: make the steps diverge.')
})
const tipTitle = computed(() => {
  if (converged.value && history.value.length > 1) return t('Minimum')
  if (last.value) return last.value.guess === last.value.actual ? t('Right') : t('Not this time')
  return ''
})
const tip = computed(() => {
  const count = history.value.length - 1
  if (converged.value && count) return t('At the minimum after {0} steps. Try another learning rate and compare.', [count])
  if (count) return regimeText(t, position.value)
  return predict.value
    ? t('The parameter starts at {0} = {1}. Guess what the first step does at η = {2}.', [label.value, num(props.config.start), rateText.value])
    : t('Click Step and watch how the length of each step follows the slope.')
})

function restart() {
  history.value = [props.config.start]
  last.value = null
}
function setRate(value: number) {
  if (locked.value) return
  touched.value = true
  position.value = Math.min(RATE_POSITIONS, Math.max(1, Math.round(value)))
  restart()
}
function advance(guess?: StepKind) {
  if (done.value || locked.value) return
  const from = current.value
  const to = next.value
  history.value = [...history.value, to]
  if (!guess) {
    last.value = null
    return
  }
  const actual = stepKind(props.config, from, to)
  last.value = { guess, actual, from, to }
  tries.value++
  if (guess === actual) hits.value++
}
function reset() {
  restart()
  hits.value = 0
  tries.value = 0
}
const choices = computed(() => [
  { value: 'closer' as const, label: t('Gets closer to the minimum') },
  { value: 'over' as const, label: t('Jumps to the other side') },
  { value: 'away' as const, label: t('Moves away from the minimum') },
])
</script>

<template>
  <section class="viz descent" :aria-label="t('Gradient descent')">
    <Markdown v-if="config.instruction" class="instruction" :src="config.instruction" />
    <MlPlotLayout>
      <template #plot>
        <UiCard class="ml-card">
          <figure class="plot">
            <figcaption class="ml-legend">
              <span class="formula"><i class="key curve-key" aria-hidden="true" />L({{ label }}) = {{ num(config.curvature) }}·({{ label }} − {{ num(config.minimum) }})² + {{ num(config.floor) }}</span>
              <span><i class="key tangent-key" aria-hidden="true" />{{ t('slope (gradient)') }}</span>
              <span><i class="key step-key" aria-hidden="true" />{{ t('steps so far') }}</span>
            </figcaption>
            <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="t('Loss curve. Step {0}: {1} = {2}, loss {3}.', [history.length - 1, label, num(current), num(loss(config, current))])">
              <defs>
                <clipPath :id="`${uid}-plot`"><rect :x="LEFT" :y="TOP" :width="RIGHT - LEFT" :height="BOTTOM - TOP" /></clipPath>
                <marker :id="`${uid}-arrow`" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                  <path d="M0 0 L10 5 L0 10 z" class="arrow-head" />
                </marker>
              </defs>
              <rect class="frame" :x="LEFT" :y="TOP" :width="RIGHT - LEFT" :height="BOTTOM - TOP" />
              <g v-for="tick in lossTicks" :key="tick">
                <line class="gridline" :x1="LEFT" :x2="RIGHT" :y1="Y(tick)" :y2="Y(tick)" />
                <text class="tick" :x="LEFT - 8" :y="Y(tick)" text-anchor="end" dominant-baseline="middle">{{ num(tickLoss(tick)) }}</text>
              </g>
              <g v-for="tick in ticks" :key="tick">
                <line class="gridline" :x1="X(tick)" :x2="X(tick)" :y1="TOP" :y2="BOTTOM" />
                <text class="tick" :x="X(tick)" :y="BOTTOM + 17" text-anchor="middle">{{ num(config.minimum + tick * reach) }}</text>
              </g>
              <path class="axis" :d="`M${LEFT} ${TOP}V${BOTTOM}H${RIGHT}`" />
              <text class="axis-label" :x="LEFT" :y="TOP - 9">L({{ label }})</text>
              <text class="axis-label" :x="RIGHT" :y="H - 5" text-anchor="end">{{ label }}</text>
              <line class="minimum" :x1="X(0)" :x2="X(0)" :y1="BASE" :y2="BOTTOM" />
              <text class="tick" :x="X(0) + 7" :y="BOTTOM - 5">{{ t('Minimum') }}</text>
              <g :clip-path="`url(#${uid}-plot)`">
                <path class="curve" :d="curve" />
                <line v-for="(s, i) in steps" :key="i" class="step" :x1="s.from.x" :y1="s.from.y" :x2="s.to.x" :y2="s.to.y" :marker-end="`url(#${uid}-arrow)`" />
                <line v-if="!offChart" class="tangent" v-bind="tangent" />
              </g>
              <circle class="ball" :class="{ off: offChart }" :cx="ball.x" :cy="ball.y" r="9" />
            </svg>
            <p v-if="offChart" class="off-note" role="status">{{ t('The parameter left the chart: the steps diverge.') }}</p>
          </figure>
        </UiCard>
      </template>

      <template #controls>
        <UiCard class="ml-card">
          <p v-if="isExercise" class="goal">{{ goalText }}</p>
          <label class="ml-slider">
            <span>{{ t('Learning rate η') }} <strong aria-hidden="true">{{ rateText }}</strong></span>
            <UiRange :model-value="position" :min="1" :max="RATE_POSITIONS" :step="1" :disabled="locked" :aria-valuetext="rateText" @update:model-value="setRate" />
          </label>
          <div class="ml-readout">
            <span>{{ t('step {0}', [history.length - 1]) }} · {{ label }} = <b>{{ num(current) }}</b> · L = {{ num(loss(config, current)) }}</span>
            <span>∂L/∂{{ label }} = <b>{{ num(gradient(config, current)) }}</b></span>
            <span v-if="predict">{{ label }} ← {{ label }} − η · ∂L/∂{{ label }}</span>
            <span v-else>{{ label }} ← {{ num(current) }} − {{ rateText }} · ({{ num(gradient(config, current)) }}) = {{ num(next) }}</span>
          </div>
          <div class="ml-actions">
            <UiButton v-if="!predict" variant="primary" size="sm" :disabled="done || locked" @click="advance()">{{ t('Step →') }}</UiButton>
            <UiButton variant="ghost" size="sm" :disabled="locked" @click="reset">{{ t('Start over') }}</UiButton>
            <UiButton v-if="!isExercise" :variant="predict ? 'ghost-green' : 'ghost'" size="sm" :aria-pressed="predict" @click="predict = !predict; last = null">{{ t('Predict each step') }}</UiButton>
          </div>
        </UiCard>
        <UiCard v-if="predict" class="ml-card">
          <div class="predict-head">
            <h3 class="label">{{ t('Predict before you step') }}</h3>
            <span class="muted">{{ t('right: {0} / {1}', [hits, tries]) }}</span>
          </div>
          <p class="question">{{ done ? t('This run is over. Change η or start over.') : t('Step {0}: what will {1} do at η = {2}?', [history.length, label, rateText]) }}</p>
          <div class="choices">
            <UiButton v-for="choice in choices" :key="choice.value" block :disabled="done" @click="advance(choice.value)">{{ choice.label }}</UiButton>
          </div>
          <p v-if="last" class="ml-readout" aria-live="polite">
            {{ label }} ← {{ num(last.from) }} − {{ rateText }} · ({{ num(gradient(config, last.from)) }}) = <b>{{ num(last.to) }}</b>
          </p>
        </UiCard>
        <div v-if="!locked" aria-live="polite"><CodeTutor :title="tipTitle" :message="tip" /></div>
      </template>
    </MlPlotLayout>
  </section>
</template>

<style scoped>
.descent { display: grid; gap: var(--space-3); min-width: 0; }
.instruction { color: var(--text-2); }
.plot { display: grid; gap: var(--space-2); margin: 0; }
.plot svg { display: block; width: 100%; }
.plot figcaption > span { display: inline-flex; align-items: center; gap: var(--space-2); }
.formula { font-family: var(--mono); color: var(--text); }
.key { width: 15px; flex: none; }
.curve-key { border-top: 3px solid var(--color-info); }
.tangent-key { border-top: 2px dashed var(--flame); }
.step-key { border-top: 3px solid var(--color-warning); }
.frame { fill: var(--bg); }
.gridline { stroke: var(--border); opacity: 0.6; }
.axis { fill: none; stroke: var(--muted); stroke-width: 1.5; }
.axis-label, .tick { fill: var(--muted); font-size: 14px; }
.axis-label { font-weight: var(--weight-bold); }
.tick { font-family: var(--mono); }
.minimum { stroke: var(--muted); stroke-dasharray: 4 4; }
.curve { fill: none; stroke: var(--color-info); stroke-width: 4; }
.tangent { stroke: var(--flame); stroke-width: 3; stroke-dasharray: 6 4; }
.step { stroke: var(--color-warning); stroke-width: 2.5; }
.arrow-head { fill: var(--color-warning); }
.ball { fill: var(--color-accent); stroke: var(--text); stroke-width: 3; }
.ball.off { fill: var(--color-danger); }
.off-note { margin: 0; color: var(--color-danger-ink); }
.ml-readout { display: grid; gap: var(--space-1); margin: 0; }
p.ml-readout { display: block; }
.ml-readout b { color: var(--color-accent-ink); }
.goal, .question, .predict-head h3 { margin: 0; }
.goal, .question { font-weight: var(--weight-bold); }
.predict-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--space-1) var(--space-2); }
.predict-head h3 { color: var(--color-warning-ink); }
.predict-head .muted { font-size: var(--text-sm); }
.choices { display: grid; gap: var(--space-2); }
.choices :deep(button) { justify-content: flex-start; text-align: start; letter-spacing: normal; text-transform: none; }
@container (max-width: 739px) {
  .axis-label, .tick { font-size: 18px; }
}
</style>
