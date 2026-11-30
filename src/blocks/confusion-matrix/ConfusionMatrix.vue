<script setup lang="ts">
import { t } from './messages.ts'
import { computed, inject, ref, watch } from 'vue'
import type { PropType } from 'vue'
import { numberFormatter } from '../../lib/i18n.ts'
import Markdown from '../../components/Markdown.vue'
import CodeTutor from '../../components/CodeTutor.vue'
import { UiButton, UiCard, UiRange } from '../../components/ui/index.ts'
import MlPlotLayout from '../MlPlotLayout.vue'
import { BLOCK_CONTEXT } from '../vue-block.ts'
import { THRESHOLD_STEP, evaluateThreshold, snap } from './threshold.ts'
import type { BlockMode, GradeResult } from '../types.ts'

const props = defineProps({
  config: {
    type: Object as PropType<{
      instruction: string; positiveLabel: string; negativeLabel: string
      positives: number[]; negatives: number[]; threshold: number
      minRecall?: number; minPrecision?: number
    }>,
    required: true,
  },
  mode: { type: String as PropType<BlockMode>, default: 'visualization' },
  answer: { type: Object as PropType<{ threshold: number }>, default: null },
  result: { type: Object as PropType<GradeResult>, default: null },
})
const ctx = inject(BLOCK_CONTEXT, null)
const isExercise = computed(() => props.mode === 'exercise')
const locked = computed(() => isExercise.value && !!props.result)

const saved = Number.isFinite(props.answer?.threshold) ? snap(props.answer.threshold) : null
const threshold = ref(isExercise.value && saved !== null ? saved : props.config.threshold)
const touched = ref(isExercise.value && saved !== null)
const selected = ref<number | null>(null)
watch(() => props.config, (config) => {
  threshold.value = config.threshold
  touched.value = false
  selected.value = null
})
watch(threshold, (value) => {
  if (isExercise.value && touched.value) ctx?.answer({ threshold: value }, { complete: true })
})

const m = computed(() => evaluateThreshold(props.config, threshold.value))
const percent = numberFormatter({ style: 'percent', maximumFractionDigits: 1 })
const fixed2 = numberFormatter({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const initial = computed(() => evaluateThreshold(props.config, props.config.threshold))
const flagged = computed(() => initial.value.tp + initial.value.fp)
const hasQuestion = computed(() => flagged.value > 0 && (!touched.value || selected.value !== null) && !locked.value)
const needsAnswer = computed(() => hasQuestion.value && selected.value === null)
const choices = computed(() => {
  const { tp, precision, recall, f1, accuracy } = initial.value
  const shareOfAll = tp / (props.config.positives.length + props.config.negatives.length)
  const distinct = new Map<string, number>()
  for (const value of [precision, accuracy, recall, shareOfAll, f1, 0.5, 1, 0, 0.25, 0.75]) {
    const label = percent(value)
    if (!distinct.has(label)) distinct.set(label, value)
    if (distinct.size === 4) break
  }
  return [...distinct.values()].sort((a, b) => a - b)
})
const goals = computed(() => ({ recall: props.config.minRecall ?? 0, precision: props.config.minPrecision ?? 0 }))
const meetsRecall = computed(() => m.value.recall + 1e-9 >= goals.value.recall)
const meetsPrecision = computed(() => m.value.precision + 1e-9 >= goals.value.precision)

const W = 640
const H = 278
const AXIS = H / 2
const X = (score: number) => 20 + score * (W - 40)
const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1]
const tickText = numberFormatter({ maximumFractionDigits: 1 })

function stackScores(scores: number[], direction: number) {
  const occupied: number[] = []
  const dots = [...scores].sort((a, b) => a - b).map((score) => {
    const x = X(score)
    const available = occupied.findIndex((last) => x - last >= 12)
    const row = available === -1 ? occupied.length : available
    occupied[row] = x
    return { x, row }
  })
  const spacing = Math.min(12, (AXIS - 40) / occupied.length)
  const size = Math.min(9, spacing * 0.82)
  return dots.map(({ x, row }) => ({ x, y: AXIS + direction * (17 + row * spacing), size }))
}
const positiveDots = computed(() => stackScores(props.config.positives, -1))
const negativeDots = computed(() => stackScores(props.config.negatives, 1))

const goalText = computed(() => {
  const { recall, precision } = goals.value
  if (!recall) return t('Goal: precision at least {0}.', [percent(precision)])
  if (!precision) return t('Goal: recall at least {0}.', [percent(recall)])
  return t('Goal: recall at least {0} and precision at least {1}.', [percent(recall), percent(precision)])
})
const tip = computed(() => {
  if (needsAnswer.value) return t('Divide true positives (TP) by all examples flagged by the model (TP + FP). Use the counts in the matrix.')
  const { fp, fn } = m.value
  const { positiveLabel, negativeLabel } = props.config
  if (!fp && !fn) return t('No mistakes at this threshold.')
  if (!fp) return t('Everything flagged is really “{0}”, but some “{0}” examples slip through. Lower the threshold to catch more.', [positiveLabel])
  if (!fn) return t('You catch every “{0}”, but some “{1}” examples are flagged too. Raise the threshold to cut false alarms.', [positiveLabel, negativeLabel])
  return t('There are mistakes of both kinds. Moving the threshold trades false alarms (FP) for misses (FN); no threshold removes both.')
})

function set(value: number) {
  if (locked.value || needsAnswer.value) return
  touched.value = true
  threshold.value = snap(value)
}
</script>

<template>
  <section class="viz confusion" :aria-label="t('Confusion matrix')">
    <Markdown v-if="config.instruction" class="instruction" :src="config.instruction" />
    <MlPlotLayout>
      <template #plot>
        <UiCard class="ml-card">
          <figure class="strip">
            <figcaption>{{ t('Model score (0 = surely “{0}”, 1 = surely “{1}”)', [config.negativeLabel, config.positiveLabel]) }}</figcaption>
            <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="t('Scores of {0} examples. Threshold {1}: {2} flagged as “{3}”.', [config.positives.length + config.negatives.length, fixed2(threshold), m.tp + m.fp, config.positiveLabel])">
              <rect class="plot-background" :x="X(0) - 10" y="15" :width="X(1) - X(0) + 20" :height="H - 26" rx="8" />
              <rect class="flagged" :x="X(threshold)" y="15" :width="X(1) + 10 - X(threshold)" :height="H - 26" rx="8" />
              <line class="axis" :x1="X(0)" :x2="X(1)" :y1="AXIS" :y2="AXIS" />
              <text v-for="tick in ticks" :key="tick" class="tick" :x="X(tick)" :y="AXIS" text-anchor="middle" dominant-baseline="central">{{ tickText(tick) }}</text>
              <rect v-for="(dot, i) in positiveDots" :key="`pos-${i}`" class="pos-dot" :x="dot.x - dot.size / 2" :y="dot.y - dot.size / 2" :width="dot.size" :height="dot.size" rx="2" />
              <circle v-for="(dot, i) in negativeDots" :key="`neg-${i}`" class="neg-dot" :cx="dot.x" :cy="dot.y" :r="dot.size / 2" />
              <line class="threshold" :x1="X(threshold)" :x2="X(threshold)" y1="6" :y2="H - 5" />
              <rect class="threshold-cap" :x="X(threshold) - 14" y="3" width="28" height="8" rx="4" />
            </svg>
            <ul class="ml-legend" :aria-label="t('Legend')">
              <li><span class="key pos" aria-hidden="true" />{{ t('really “{0}”', [config.positiveLabel]) }}</li>
              <li><span class="key neg" aria-hidden="true" />{{ t('really “{0}”', [config.negativeLabel]) }}</li>
              <li><span class="key area" aria-hidden="true" />{{ t('flagged as “{0}”', [config.positiveLabel]) }}</li>
            </ul>
          </figure>
        </UiCard>
        <UiCard class="ml-card details">
          <table class="matrix">
            <caption class="sr-only">{{ t('Confusion matrix') }}</caption>
            <thead>
              <tr>
                <td />
                <th scope="col">{{ t('Model: “{0}”', [config.positiveLabel]) }}</th>
                <th scope="col">{{ t('Model: “{0}”', [config.negativeLabel]) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{{ t('Really “{0}”', [config.positiveLabel]) }}</th>
                <td class="cell good"><strong>{{ m.tp }}</strong><abbr>TP</abbr><span>{{ t('caught') }}</span></td>
                <td class="cell" :class="{ bad: m.fn }"><strong>{{ m.fn }}</strong><abbr>FN</abbr><span>{{ t('missed') }}</span></td>
              </tr>
              <tr>
                <th scope="row">{{ t('Really “{0}”', [config.negativeLabel]) }}</th>
                <td class="cell" :class="{ bad: m.fp }"><strong>{{ m.fp }}</strong><abbr>FP</abbr><span>{{ t('false alarm') }}</span></td>
                <td class="cell good"><strong>{{ m.tn }}</strong><abbr>TN</abbr><span>{{ t('correctly passed') }}</span></td>
              </tr>
            </tbody>
          </table>
          <dl class="metrics">
            <div class="metric" :class="isExercise && goals.precision && (meetsPrecision ? 'ok' : 'short')">
              <dt class="label">Precision</dt>
              <dd><strong>{{ needsAnswer ? '?' : percent(m.precision) }}</strong><span>TP / (TP + FP)</span></dd>
            </div>
            <div class="metric" :class="isExercise && goals.recall && (meetsRecall ? 'ok' : 'short')">
              <dt class="label">Recall</dt>
              <dd><strong>{{ percent(m.recall) }}</strong><span>TP / (TP + FN)</span></dd>
            </div>
            <div class="metric"><dt class="label">F1</dt><dd><strong>{{ percent(m.f1) }}</strong></dd></div>
            <div class="metric"><dt class="label">Accuracy</dt><dd><strong>{{ percent(m.accuracy) }}</strong></dd></div>
          </dl>
        </UiCard>
      </template>

      <template #controls>
        <UiCard v-if="hasQuestion" class="ml-card quiz">
          <h3 class="label">{{ t('Question at threshold {0}', [fixed2(config.threshold)]) }}</h3>
          <p class="question">{{ t('The model flagged {0} as “{1}”. What is its precision?', [flagged, config.positiveLabel]) }}</p>
          <div class="choices">
            <UiButton v-for="choice in choices" :key="choice" :aria-disabled="!needsAnswer || undefined"
              :variant="selected === null ? 'default' : choice === initial.precision ? 'ghost-green' : choice === selected ? 'ghost-red' : 'default'"
              @click="needsAnswer && (selected = choice)"
            >{{ percent(choice) }}</UiButton>
          </div>
          <p v-if="selected !== null" class="feedback" role="status">{{ t('Precision is {0}. Of the {2} flagged examples, {1} are true positives.', [percent(initial.precision), initial.tp, flagged]) }}</p>
        </UiCard>
        <UiCard class="ml-card">
          <p v-if="isExercise" class="goal">{{ goalText }}</p>
          <label class="ml-slider">
            <span>{{ t('Decision threshold') }} <strong aria-hidden="true">{{ fixed2(threshold) }}</strong></span>
            <UiRange :model-value="threshold" :min="0" :max="1" :step="THRESHOLD_STEP" :disabled="locked || needsAnswer" :aria-valuetext="fixed2(threshold)" @update:model-value="set" />
          </label>
          <p v-if="needsAnswer" class="feedback">{{ t('Answer the question to unlock the slider.') }}</p>
        </UiCard>
        <div v-if="!locked" aria-live="polite"><CodeTutor :message="tip" /></div>
      </template>
    </MlPlotLayout>
  </section>
</template>

<style scoped>
.confusion {
  --class-positive: var(--flame);
  --class-negative: var(--color-accent);
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
.instruction { color: var(--text-2); }
.question, .goal, .quiz h3, .feedback { margin: 0; }
.question, .goal, .strip figcaption { font-weight: var(--weight-bold); }
.quiz h3 { color: var(--color-warning-ink); }
.feedback { font-size: var(--text-sm); color: var(--text-2); }
.strip { display: grid; gap: var(--space-2); margin: 0; }
.strip svg { width: 100%; display: block; }
.strip figcaption { color: var(--text-2); }
.plot-background { fill: var(--bg); }
.flagged { fill: var(--class-positive); opacity: 0.14; }
.axis { stroke: var(--muted); stroke-width: 1.5; }
.tick { fill: var(--muted); stroke: var(--bg); stroke-width: 4; paint-order: stroke; font: 14px var(--mono); }
.pos-dot { fill: var(--class-positive); }
.neg-dot { fill: var(--class-negative); }
.threshold { stroke: var(--text); stroke-width: 2.5; }
.threshold-cap { fill: var(--text); }
.key { width: 10px; height: 10px; flex: none; }
.key.pos { border-radius: 2px; background: var(--class-positive); }
.key.neg { border-radius: 50%; background: var(--class-negative); }
.key.area { width: 15px; border-radius: 2px; background: color-mix(in srgb, var(--class-positive) 28%, transparent); }
.details { container-type: inline-size; }
.matrix { width: 100%; border-collapse: separate; border-spacing: var(--space-1); table-layout: fixed; }
.matrix th { color: var(--muted); font-size: var(--text-xs); text-align: start; }
.matrix th, .cell { overflow-wrap: anywhere; }
.cell {
  padding: var(--space-2);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  font-size: var(--text-sm);
  vertical-align: top;
}
.cell strong, .metric strong {
  display: block;
  font-family: var(--mono);
  font-size: clamp(17px, 4cqi, 29px);
  font-weight: var(--weight-black);
  font-variant-numeric: tabular-nums;
}
.cell abbr { display: block; font-family: var(--mono); font-weight: var(--weight-bold); text-decoration: none; }
.cell.good { background: var(--color-success-soft); color: var(--color-success-ink); }
.cell.bad { background: var(--color-danger-soft); color: var(--color-danger-ink); }
.metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); margin: 0; }
.metric dd { margin: 0; line-height: 1.3; }
.metric dd span { color: var(--muted); font: var(--text-xs) var(--mono); }
.metric.ok strong { color: var(--color-success-ink); }
.metric.short strong { color: var(--color-danger-ink); }
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
@container (min-width: 1050px) {
  .details { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); align-items: center; }
}
@container (max-width: 739px) {
  .tick { font-size: 18px; }
}
</style>
