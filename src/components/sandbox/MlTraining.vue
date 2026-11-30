<script setup lang="ts">
import { computed } from 'vue'
import { t, numberFormatter } from '../../lib/i18n.ts'
import { UiCard, UiTag } from '../ui/index.ts'
import TrainingPlot from './TrainingPlot.vue'
import { collectTrainingSeries, validationTrend } from './training-series.ts'

const { rows = [], running, ran } = defineProps<{
  rows?: Record<string, number>[]
  running?: boolean
  ran?: boolean
}>()
const format = numberFormatter({ maximumSignificantDigits: 4 })
const log = computed(() => collectTrainingSeries(rows))
const axisLabel = computed(() => {
  if (log.value.xKey === 'epoch') return t('Epoch')
  if (log.value.xKey === 'iter' || log.value.xKey === 'iteration') return t('Iteration')
  return t('Step')
})
const charts = computed(() => {
  const { series } = log.value
  const train = series.find(({ key }) => key === 'train_loss') ?? series.find(({ key }) => key === 'loss')
  const val = series.find(({ key }) => key === 'val_loss')
  const pair = train && val ? { series: [train, val], trend: validationTrend(train, val) } : null
  const singles = series.filter((line) => !pair?.series.includes(line)).map((line) => ({
    series: [line],
    trend: undefined,
  }))
  return pair ? [pair, ...singles] : singles
})
</script>

<template>
  <div class="ml-training">
    <p v-if="running" class="message muted" role="status">{{ t('Running in the container…') }}</p>
    <p v-else-if="!charts.length" class="message muted">
      {{ ran ? t('This run logged no training values.') : t('The training curve appears after you run the script.') }}
      {{ t('Log values with thinkling.log(epoch=…, loss=…, val_loss=…) or thinkling.log_model(model).') }}
    </p>
    <UiCard v-for="(chart, i) in running ? [] : charts" :key="chart.series[0].key" class="training-card">
      <div class="overview">
        <dl class="metrics">
          <div v-if="i === 0">
            <dt class="label">{{ axisLabel }}</dt>
            <dd>{{ format(log.lastX) }}</dd>
          </div>
          <div v-for="(line, j) in chart.series" :key="line.key" class="metric" :class="{ validation: j === 1 }">
            <dt class="label"><span class="line-key" aria-hidden="true" />{{ line.key }}</dt>
            <dd>{{ format(line.points.at(-1)?.[1]) }}</dd>
          </div>
        </dl>
        <div v-if="chart.trend" class="training-note">
          <UiTag v-if="chart.trend.overfitting" tone="red">{{ t('Possible overfitting') }}</UiTag>
          <span class="best-point">{{ t('Best validation point: {0}', [format(chart.trend.best[0])]) }}</span>
        </div>
      </div>
      <TrainingPlot
        :series="chart.series"
        :title="chart.trend ? t('Training and validation loss') : t('{0} over {1} points, last value {2}', [chart.series[0].key, chart.series[0].points.length, format(chart.series[0].points.at(-1)?.[1])])"
        :axis-label="axisLabel"
        :best="chart.trend?.best"
        :overfitting="chart.trend?.overfitting"
        :loss="chart.series.some(({ key }) => ['loss', 'train_loss', 'val_loss'].includes(key))"
      />
      <p v-if="chart.trend?.overfitting" class="footnote" role="status">{{ t('Validation loss is rising while training loss keeps falling: the model starts to overfit.') }}</p>
    </UiCard>
  </div>
</template>

<style scoped>
.ml-training { display: grid; gap: var(--space-3); min-width: 0; font-family: var(--font); container-type: inline-size; }
.message { margin: 0; }
.training-card { display: grid; gap: var(--space-3); min-width: 0; padding: clamp(var(--space-3), 2cqi, var(--space-4)); }
.overview { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: start; gap: var(--space-3); }
.metrics { display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-6); margin: 0; }
.metric .label { display: flex; align-items: center; gap: var(--space-2); }
.metrics dd { margin: var(--space-1) 0 0; font: var(--weight-bold) clamp(var(--text-base), 3cqi, var(--text-xl)) var(--mono); }
.metric dd { color: var(--color-accent-ink); }
.validation dd { color: var(--flame); }
.line-key { width: var(--space-4); border-top: 3px solid var(--color-accent); }
.validation .line-key { border-top: 3px dashed var(--flame); }
.training-note { display: grid; justify-items: end; gap: var(--space-2); font-size: var(--text-sm); }
.footnote { margin: 0; color: var(--muted); font-size: var(--text-sm); }
.best-point { color: var(--color-warning-ink); font-weight: var(--weight-bold); }
</style>
