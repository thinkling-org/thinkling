<script setup lang="ts">
import { computed } from 'vue'
import { numberFormatter, t } from '../../lib/i18n.ts'
import type { TrainingPoint, TrainingSeries } from './training-series.ts'

const props = defineProps<{
  series: TrainingSeries[]
  title: string
  axisLabel: string
  best?: TrainingPoint
  overfitting?: boolean
  loss?: boolean
}>()

const W = 740
const H = 220
const LEFT = 62
const RIGHT = W - 22
const TOP = 12
const BOTTOM = H - 40
const standard = numberFormatter({ maximumSignificantDigits: 4 })
const scientific = numberFormatter({ notation: 'scientific', maximumSignificantDigits: 3 })
const num = (value: number) => {
  const abs = Math.abs(value)
  return abs >= 100_000 || (abs > 0 && abs < 0.001) ? scientific(value) : standard(value)
}

function fraction(value: number, low: number, high: number) {
  if (high === low) return 0.5
  const span = high - low
  return Number.isFinite(span) ? (value - low) / span : (value / 2 - low / 2) / (high / 2 - low / 2)
}

const plot = computed(() => {
  const points = props.series.flatMap((line) => line.points)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const firstX = Math.min(...xs)
  const xMin = props.loss && firstX === 1 ? 0 : firstX
  const xMax = Math.max(...xs)
  const minValue = Math.min(...ys)
  const yMin = props.loss && minValue >= 0 ? 0 : minValue
  const maxValue = Math.max(...ys)
  const unit = 10 ** Math.floor(Math.log10(maxValue))
  const rounded = Math.ceil(maxValue / unit * 2) / 2 * unit
  const yMax = yMin === 0 && Number.isFinite(rounded) ? rounded : maxValue
  const X = (x: number) => LEFT + fraction(x, xMin, xMax) * (RIGHT - LEFT)
  const Y = (y: number) => BOTTOM - fraction(y, yMin, yMax) * (BOTTOM - TOP)
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  const wholeX = xs.every(Number.isInteger)
  const xValues = [...new Set(ticks.map((p) => {
    const x = xMin * (1 - p) + xMax * p
    return wholeX ? Math.round(x) : x
  }))]
  const yValues = yMin === yMax ? [yMin] : ticks.map((p) => yMin * (1 - p) + yMax * p)
  return {
    xTicks: xValues.map((value) => ({ value, x: X(value) })),
    yTicks: yValues.map((value) => ({ value, y: Y(value) })),
    best: props.best ? { value: props.best[0], x: X(props.best[0]), y: Y(props.best[1]) } : null,
    paths: props.series.map(({ key, points: line }) => ({
      key,
      point: line.length === 1 ? { cx: X(line[0][0]), cy: Y(line[0][1]) } : null,
      d: line.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join(' '),
    })),
  }
})
</script>

<template>
  <svg :viewBox="`0 0 ${W} ${H}`" class="training-plot" role="img" :aria-label="title">
    <rect class="frame" :x="LEFT" :y="TOP" :width="RIGHT - LEFT" :height="BOTTOM - TOP" />
    <rect v-if="overfitting && plot.best" class="risk-zone" :x="plot.best.x" :y="TOP" :width="RIGHT - plot.best.x" :height="BOTTOM - TOP" />
    <g class="ticks">
      <g v-for="tick in plot.yTicks" :key="tick.value">
        <line :x1="LEFT" :x2="RIGHT" :y1="tick.y" :y2="tick.y" />
        <text :x="LEFT - 8" :y="tick.y" dominant-baseline="middle" text-anchor="end">{{ num(tick.value) }}</text>
      </g>
      <g v-for="tick in plot.xTicks" :key="tick.value">
        <line :x1="tick.x" :x2="tick.x" :y1="TOP" :y2="BOTTOM" />
        <text :x="tick.x" :y="BOTTOM + 17" text-anchor="middle">{{ num(tick.value) }}</text>
      </g>
    </g>
    <path class="axis" :d="`M${LEFT} ${TOP}V${BOTTOM}H${RIGHT}`" />
    <text class="axis-title" :x="RIGHT" :y="H - 5" text-anchor="end">{{ axisLabel }}</text>
    <g v-for="(line, i) in plot.paths" :key="line.key" :class="{ validation: i === 1 }">
      <circle v-if="line.point" class="point" r="3.5" v-bind="line.point" />
      <path v-else class="curve" :d="line.d" />
    </g>
    <g v-if="plot.best" class="best">
      <title>{{ t('Best validation point: {0}', [num(plot.best.value)]) }}</title>
      <line :x1="plot.best.x" :x2="plot.best.x" :y1="TOP" :y2="BOTTOM" />
      <circle :cx="plot.best.x" :cy="plot.best.y" r="4" />
    </g>
  </svg>
</template>

<style scoped>
.training-plot { display: block; width: 100%; min-width: 0; max-height: 242px; }
.frame { fill: var(--surface-2); }
.risk-zone { fill: var(--color-danger); opacity: 0.10; }
.ticks line { stroke: var(--border); }
.ticks text, .axis-title { fill: var(--muted); font: 13px var(--mono); }
.axis { fill: none; stroke: var(--faint); stroke-width: 1.5; }
.curve { fill: none; stroke: var(--color-accent); stroke-width: 2.75; stroke-linecap: round; stroke-linejoin: round; }
.point { fill: var(--color-accent); }
.validation .curve { stroke: var(--flame); stroke-dasharray: 7 3; }
.validation .point { fill: var(--flame); }
.best line { stroke: var(--color-warning); stroke-width: 1.5; stroke-dasharray: 4 4; }
.best circle { fill: var(--color-warning); stroke: var(--bg); stroke-width: 1.5; }
@container (max-width: 560px) {
  .ticks text, .axis-title { font-size: 18px; }
}
</style>
