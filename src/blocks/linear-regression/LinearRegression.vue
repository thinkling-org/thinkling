<script setup lang="ts">
import { numberFormatter } from '../../lib/i18n.ts'
import { t } from './messages.ts'
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch, watchPostEffect } from 'vue'
import { evaluateRegression } from './regression.ts'
import type { RegressionModel, RegressionParameters } from './regression.ts'
import MlPlotLayout from '../MlPlotLayout.vue'
import CodeTutor from '../../components/CodeTutor.vue'
import { UiButton, UiCard, UiChip, UiRange } from '../../components/ui/index.ts'

const props = defineProps<{ config: { instruction: string; xLabel: string; yLabel: string; model: RegressionModel } }>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = shallowRef({ width: 0, height: 0 })
const parameters = shallowRef({ ...props.config.model.initial })
const showSquares = shallowRef(false)
const result = computed(() => evaluateRegression(props.config.model, parameters.value))
const tickFormat = numberFormatter({ notation: 'compact', maximumSignificantDigits: 4 })
const numberFormat = numberFormatter({ maximumSignificantDigits: 6 })
const scientific = numberFormatter({ notation: 'scientific', maximumSignificantDigits: 3 })
const sliderSteps = 1000
let resizeObserver: ResizeObserver | undefined
let animation = 0

function formatNumber(value: number, formatter = numberFormat) {
  const magnitude = Math.abs(value)
  return magnitude && (magnitude < 0.001 || magnitude >= 1e9)
    ? scientific(value)
    : formatter(value)
}

function slider(key: keyof RegressionParameters, range: 'riseRange' | 'startRange') {
  return computed({
    get() {
      const [min, max] = props.config.model[range]
      return Math.round((parameters.value[key] - min) / (max - min) * sliderSteps)
    },
    set(position: number) {
      cancelAnimationFrame(animation)
      const [min, max] = props.config.model[range]
      parameters.value = { ...parameters.value, [key]: min + (max - min) * position / sliderSteps }
    },
  })
}
const risePosition = slider('rise', 'riseRange')
const startPosition = slider('start', 'startRange')

function resetLine() {
  cancelAnimationFrame(animation)
  parameters.value = { ...props.config.model.initial }
}

function showBestFit() {
  cancelAnimationFrame(animation)
  const { fit } = props.config.model
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    parameters.value = { ...fit }
    return
  }
  const origin = { ...parameters.value }
  const beganAt = performance.now()
  const advance = (now: number) => {
    const progress = Math.min((now - beganAt) / 320, 1)
    if (progress >= 1) {
      parameters.value = { ...fit }
      return
    }
    const eased = 1 - (1 - progress) ** 3
    parameters.value = {
      start: origin.start + (fit.start - origin.start) * eased,
      rise: origin.rise + (fit.rise - origin.rise) * eased,
    }
    animation = requestAnimationFrame(advance)
  }
  animation = requestAnimationFrame(advance)
}

watch(() => props.config.model, resetLine)

onMounted(() => {
  const plot = canvas.value
  const measure = () => {
    size.value = { width: plot.clientWidth, height: plot.clientHeight }
  }
  measure()
  resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(plot)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  cancelAnimationFrame(animation)
})

watchPostEffect(() => {
  const plot = canvas.value
  const { width, height } = size.value
  if (!plot || !width || !height) return
  const ctx = plot.getContext('2d')
  if (!ctx) return
  const style = getComputedStyle(plot)
  const color = (name) => style.getPropertyValue(name).trim()
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const pixelWidth = Math.round(width * scale)
  const pixelHeight = Math.round(height * scale)
  if (plot.width !== pixelWidth) plot.width = pixelWidth
  if (plot.height !== pixelHeight) plot.height = pixelHeight
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.font = `${color('--weight-medium')} ${color('--text-xs')} ${color('--mono')}`

  const { xMin, xSpan, yRange: [yMin, yMax] } = props.config.model
  const xTicks = width < 440 ? 2 : 4
  const gridLabel = (value) => formatNumber(value, tickFormat)
  const yLabels = Array.from({ length: 5 }, (_, index) => gridLabel(yMin + (yMax - yMin) * index / 4))
  const xLabels = Array.from({ length: xTicks + 1 }, (_, index) => gridLabel(xMin + xSpan * (index / xTicks)))
  const yLabelWidth = Math.max(...yLabels.map((label) => ctx.measureText(label).width))
  const left = Math.max(yLabelWidth + 12, ctx.measureText(xLabels[0]).width / 2 + 6)
  const right = width - ctx.measureText(xLabels.at(-1)).width / 2 - 6
  const top = 12
  const bottom = height - 25
  const x = (fraction) => left + (right - left) * fraction
  const y = (value) => bottom - (bottom - top) * ((value - yMin) / (yMax - yMin))
  const segment = (x1, y1, x2, y2) => {
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
  }

  ctx.fillStyle = color('--muted')
  ctx.strokeStyle = color('--border')
  ctx.lineWidth = 1
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.beginPath()
  yLabels.forEach((label, index) => {
    const position = bottom - (bottom - top) * (index / 4)
    segment(left, position, right, position)
    ctx.fillText(label, left - 8, position)
  })
  segment(left, top, left, bottom)
  for (let index = 1; index <= xTicks; index++) {
    const position = x(index / xTicks)
    segment(position, top, position, bottom)
  }
  ctx.stroke()
  ctx.textAlign = 'center'
  xLabels.forEach((label, index) => ctx.fillText(label, x(index / xTicks), bottom + 14))

  ctx.save()
  ctx.beginPath()
  ctx.rect(left - 5, top - 5, right - left + 10, bottom - top + 10)
  ctx.clip()
  const { rows } = result.value
  if (showSquares.value) {
    ctx.fillStyle = color('--color-danger-soft')
    for (const row of rows) {
      const length = Math.abs(y(row.y) - y(row.predicted))
      ctx.fillRect(Math.min(x(row.xFraction), right - length), Math.min(y(row.y), y(row.predicted)), length, length)
    }
  }
  ctx.strokeStyle = color('--color-danger')
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  for (const row of rows) {
    const px = x(row.xFraction)
    segment(px, y(row.y), px, y(row.predicted))
  }
  ctx.stroke()

  const { start, rise } = parameters.value
  ctx.strokeStyle = color('--color-accent')
  ctx.lineWidth = 3
  ctx.setLineDash([])
  ctx.beginPath()
  segment(left, y(start), right, y(start + rise))
  ctx.stroke()

  ctx.fillStyle = color('--text')
  ctx.strokeStyle = color('--surface')
  ctx.lineWidth = 1.5
  const pointRadius = width < 480 ? 4.5 : 6
  for (const row of rows) {
    ctx.beginPath()
    ctx.arc(x(row.xFraction), y(row.y), pointRadius, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
})

const slope = computed(() => parameters.value.rise / props.config.model.xSpan)
const equationX = computed(() => {
  const xMin = props.config.model.xMin
  return xMin ? `(x ${xMin > 0 ? '−' : '+'} ${formatNumber(Math.abs(xMin))})` : 'x'
})
</script>

<template>
  <section class="regression" :aria-label="t('Fit a line to the data')">
    <MlPlotLayout>
      <template #plot>
        <UiCard class="ml-card">
          <div class="chart-header">
            <p class="equation">
              ŷ = <strong class="weight">{{ formatNumber(slope) }}</strong> · {{ equationX }}
              {{ parameters.start < 0 ? '−' : '+' }}
              <strong class="offset">{{ formatNumber(Math.abs(parameters.start)) }}</strong>
            </p>
            <UiChip v-model:pressed="showSquares">{{ t('Show squared errors') }}</UiChip>
          </div>
          <figure class="chart">
            <div class="axis-label">{{ config.yLabel }}</div>
            <canvas ref="canvas" class="plot" role="img" :aria-label="t('Fit chart. Horizontal axis: {0}. Vertical axis: {1}.', [config.xLabel, config.yLabel])" />
            <div class="axis-label x-label">{{ config.xLabel }}</div>
            <ul class="ml-legend" :aria-label="t('Legend')">
              <li><span class="key point" aria-hidden="true"></span>{{ t('Observation') }}</li>
              <li><span class="key fit" aria-hidden="true"></span>{{ t('Fitted line') }}</li>
              <li><span class="key residual" aria-hidden="true"></span>{{ t('Prediction error') }}</li>
            </ul>
          </figure>
        </UiCard>
      </template>
      <template #controls>
        <UiCard class="ml-card metrics">
          <dl>
            <div class="main-metric">
              <dt>{{ t('Mean squared error') }} <span class="metric-symbol">MSE</span></dt>
              <dd><output :aria-label="t('Mean squared error')" aria-live="off">{{ formatNumber(result.mse) }}</output></dd>
            </div>
            <div>
              <dt><abbr :title="t('Mean absolute error')">MAE</abbr></dt>
              <dd><output :aria-label="t('Mean absolute error')" aria-live="off">{{ formatNumber(result.mae) }}</output></dd>
            </div>
            <div>
              <dt>{{ t('Points') }}</dt>
              <dd>{{ numberFormat(result.rows.length) }}</dd>
            </div>
          </dl>
        </UiCard>

        <UiCard class="ml-card controls">
          <label class="ml-slider">
            <span>{{ t('Slope') }} <strong aria-hidden="true">{{ formatNumber(slope) }}</strong></span>
            <UiRange v-model="risePosition" :min="0" :max="sliderSteps" :aria-valuetext="formatNumber(slope)" />
          </label>
          <label class="ml-slider">
            <span>{{ t('Height at x =') }} {{ formatNumber(config.model.xMin) }} <strong aria-hidden="true">{{ formatNumber(parameters.start) }}</strong></span>
            <UiRange
              v-model="startPosition"
              :min="0"
              :max="sliderSteps"
              :aria-valuetext="t('{0} at x = {1}', [formatNumber(parameters.start), formatNumber(config.model.xMin)])"
            />
          </label>
          <div class="ml-actions">
            <UiButton variant="ghost" size="sm" @click="resetLine">{{ t('Reset line') }}</UiButton>
            <UiButton size="sm" @click="showBestFit">{{ t('Show best fit') }}</UiButton>
          </div>
        </UiCard>

        <CodeTutor class="instruction" :message="config.instruction" />
      </template>
    </MlPlotLayout>

    <details class="values">
      <summary>{{ t('Show data and predictions') }}</summary>
      <div class="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">{{ config.xLabel }}</th><th scope="col">{{ config.yLabel }}</th><th scope="col">{{ t('Prediction') }}</th><th scope="col">{{ t('Difference') }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in result.rows" :key="index">
              <td>{{ formatNumber(row.x) }}</td>
              <td>{{ formatNumber(row.y) }}</td>
              <td>{{ formatNumber(row.predicted) }}</td>
              <td>{{ formatNumber(row.residual) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </section>
</template>

<style scoped>
.regression {
  container-type: inline-size;
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.chart-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  justify-content: space-between;
}
.equation {
  margin: 0;
  color: var(--text);
  font-family: var(--mono);
  font-weight: var(--weight-bold);
  font-size: clamp(var(--text-sm), 2.5cqi, var(--text-xl));
  overflow-wrap: anywhere;
}
.weight {
  color: var(--color-accent-ink);
}
.offset {
  color: var(--color-warning-ink);
}
.chart {
  margin: 0;
  min-width: 0;
}
.plot {
  display: block;
  width: 100%;
  height: clamp(165px, 48cqi, 355px);
}
.axis-label,
.values {
  color: var(--muted);
  font-size: var(--text-sm);
}
.axis-label {
  overflow-wrap: anywhere;
}
.x-label {
  text-align: right;
}
.chart .ml-legend { margin-top: var(--space-2); }
.key {
  width: var(--space-4);
}
.point {
  width: var(--space-2);
  height: var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--text);
}
.fit {
  border-top: var(--border-width) solid var(--color-accent);
}
.residual {
  border-top: var(--border-width) dashed var(--color-danger);
}
.metrics dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0;
}
.main-metric {
  grid-column: 1 / -1;
  border-bottom: 1px solid var(--border);
  padding-bottom: var(--space-3);
}
.metrics dt {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-1);
  color: var(--muted);
  font-size: var(--text-sm);
  font-weight: var(--weight-bold);
}
.metric-symbol {
  color: var(--color-accent-ink);
}
.metrics dd {
  margin: 0;
  color: var(--text);
  font-family: var(--mono);
  font-weight: var(--weight-bold);
  font-size: var(--text-xl);
  overflow-wrap: anywhere;
}
.main-metric dd {
  font-size: clamp(var(--text-xl), 4cqi, 2.25rem);
}
.controls { order: -1; }
.instruction {
  margin-top: var(--space-1);
}
.values summary {
  cursor: pointer;
}
.table-scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin-top: var(--space-2);
  color: var(--text-2);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
th,
td {
  border-bottom: 1px solid var(--border);
  padding: var(--space-1) var(--space-2);
}
@container (min-width: 740px) {
  .plot {
    height: clamp(300px, 34cqi, 470px);
  }
  .controls {
    order: 0;
  }
}
</style>
