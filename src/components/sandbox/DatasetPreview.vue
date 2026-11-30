<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { columnStats, correlations, CSV_PREVIEW_PAGE_SIZE, histogram, isCompactCsvPreview } from '../../lib/csv.ts'
import type { Table } from '../../lib/csv.ts'
import { numberFormatter, t } from '../../lib/i18n.ts'
import { UiButton, UiCard, UiChoiceGroup, UiIconButton, UiTag } from '../ui/index.ts'

const props = defineProps<{ table: Table; showDimensions?: boolean }>()
const compact = computed(() => isCompactCsvPreview(props.table))
const page = shallowRef(0)
const column = shallowRef(0)
const view = defineModel<'table' | 'stats' | 'corr'>('view', { default: 'table' })
const num = numberFormatter({ maximumSignificantDigits: 5 })
const fixed2 = numberFormatter({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const stats = computed(() => columnStats(props.table))
const canCorrelate = computed(() => props.table.rows.length >= 2 && stats.value.filter((item) => item.numeric).length >= 2)
const views = computed(() => [
  { value: 'table' as const, label: t('Table') },
  { value: 'stats' as const, label: t('Statistics') },
  ...(canCorrelate.value ? [{ value: 'corr' as const, label: t('Correlation') }] : []),
])
const columns = computed(() => stats.value.map((stat) => ({
  ...stat,
  bars: stat.values ? histogram(stat.values) : stat.categories ?? [],
})))
const selected = computed(() => columns.value[column.value])
const selectedBins = computed(() => selected.value?.values ? histogram(selected.value.values) : [])
const corr = computed(() => correlations(props.table, stats.value))
const firstRow = computed(() => page.value * CSV_PREVIEW_PAGE_SIZE)
const pageRows = computed(() => props.table.rows.slice(firstRow.value, firstRow.value + CSV_PREVIEW_PAGE_SIZE))
const rowEnd = computed(() => firstRow.value + pageRows.value.length)
watch(() => props.table, () => {
  page.value = 0
  column.value = 0
})
watch(canCorrelate, (available) => {
  if (!available && view.value === 'corr') view.value = 'table'
}, { immediate: true })

function heights(bars: readonly { count: number }[]) {
  const max = Math.max(1, ...bars.map((bar) => bar.count))
  return bars.map(({ count }) => `${100 * count / max}%`)
}
const detailHeights = computed(() => heights(selectedBins.value))
const miniHeights = computed(() => columns.value.map((item) => heights(item.bars)))
const tint = (r: number | null) => r === null ? '' : `color-mix(in srgb, ${r >= 0 ? 'var(--color-info)' : 'var(--color-warning)'} ${Math.round(Math.abs(r) * 45)}%, transparent)`
</script>

<template>
  <div class="dataset-preview" :class="{ compact }">
    <div v-if="showDimensions || table.columns.length" class="preview-toolbar">
      <p v-if="showDimensions" class="dimensions muted">{{ t('Rows {0} · Columns {1}', [num(table.rows.length), num(table.columnCount)]) }}</p>
      <UiChoiceGroup v-if="table.columns.length" v-model="view" :options="views" :label="t('View')" />
    </div>
    <p v-if="table.hasMoreRows" class="sample muted">{{ t('Showing the first {0} rows.', [num(table.rows.length)]) }}</p>
    <p v-if="table.columns.length < table.columnCount" class="sample muted">{{ t('Showing the first {0} columns.', [num(table.columns.length)]) }}</p>
    <p v-if="!table.columns.length" class="sample muted">{{ t('This CSV is empty.') }}</p>

    <div v-else-if="view === 'corr'" class="table-scroll">
      <p v-if="corr.hasMoreColumns" class="sample muted">{{ t('Showing the first {0} numeric columns.', [corr.columns.length]) }}</p>
      <table class="data-table">
        <thead><tr><td /><th v-for="(name, i) in corr.columns" :key="i" scope="col">{{ name }}</th></tr></thead>
        <tbody>
          <tr v-for="(row, i) in corr.matrix" :key="i">
            <th scope="row">{{ corr.columns[i] }}</th>
            <td v-for="(r, j) in row" :key="j" :style="{ background: tint(r) }">{{ r === null ? '—' : fixed2(r) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-else>
      <div v-if="view === 'table' && columns.length > 1" class="column-picker" :aria-label="t('Columns')" role="group">
        <UiButton v-for="(item, i) in columns" :key="i" class="column-option"
          :aria-pressed="column === i" @click="column = i"
        >
          <span class="column-head"><strong>{{ item.name }}</strong><UiTag :tone="item.numeric ? 'neutral' : 'yellow'">{{ item.numeric ? t('Numeric') : t('text') }}</UiTag></span>
          <span class="mini-bars" aria-hidden="true">
            <span v-for="(height, j) in miniHeights[i]" :key="j" :style="{ height }" />
          </span>
          <span class="column-counts muted">{{ t('missing') }} {{ num(item.missing) }} · {{ t('unique') }} {{ num(item.unique) }}</span>
        </UiButton>
      </div>
      <div class="preview-grid">
        <div v-if="view === 'table' || !compact" class="table-panel">
          <div v-if="view === 'table'" class="table-scroll" tabindex="0" :aria-label="t('Table')" role="region">
            <table class="data-table">
              <thead><tr><th scope="col">#</th><th v-for="(name, i) in table.columns" :key="i" scope="col" :class="{ picked: columns.length > 1 && i === column, numeric: columns[i]?.numeric }">{{ name }}</th></tr></thead>
              <tbody>
                <tr v-for="(row, i) in pageRows" :key="firstRow + i">
                  <td class="muted">{{ num(firstRow + i + 1) }}</td>
                  <td v-for="(value, j) in row" :key="j" :class="{ picked: columns.length > 1 && j === column, numeric: columns[j]?.numeric }">{{ value }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="table-scroll" tabindex="0" :aria-label="t('Statistics')" role="region">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ t('Column') }}</th><th scope="col">{{ t('mean') }}</th><th scope="col">{{ t('std') }}</th>
                  <th scope="col">min</th><th scope="col">max</th><th scope="col">{{ t('unique') }}</th><th scope="col">{{ t('missing') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(item, i) in stats" :key="i" :class="{ picked: i === column }">
                  <th scope="row"><UiButton variant="link" :aria-pressed="i === column" @click="column = i">{{ item.name }}</UiButton></th>
                  <template v-if="item.numeric">
                    <td>{{ num(item.mean) }}</td><td>{{ num(item.std) }}</td><td>{{ num(item.min) }}</td><td>{{ num(item.max) }}</td>
                  </template>
                  <td v-else colspan="4" class="muted">{{ t('text') }}</td>
                  <td>{{ num(item.unique) }}</td><td>{{ num(item.missing) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="view === 'table' && table.rows.length > CSV_PREVIEW_PAGE_SIZE" class="pagination">
            <UiIconButton :label="t('Previous page')" icon="arrow-left" size="sm" variant="outlined" :disabled="page === 0" @click="page--" />
            <UiIconButton :label="t('Next page')" icon="arrow-right" size="sm" variant="outlined" :disabled="rowEnd >= table.rows.length" @click="page++" />
            <span class="muted" role="status">{{ t('Rows {0}–{1} of {2}', [num(firstRow + 1), num(rowEnd), num(table.rows.length)]) }}</span>
          </div>
        </div>
        <UiCard v-if="selected && (!compact || view === 'stats')" as="aside" class="column-detail" :aria-label="selected.name">
          <div class="column-head"><strong>{{ selected.name }}</strong><UiTag :tone="selected.numeric ? 'accent' : 'yellow'">{{ selected.numeric ? t('Numeric') : t('text') }}</UiTag></div>
          <figure v-if="selected.numeric" class="hist">
            <div class="hist-bars" role="img" :aria-label="t('Histogram of {0}', [selected.name])">
              <span v-for="(bin, i) in selectedBins" :key="i" :style="{ height: detailHeights[i] }" :title="`${num(bin.from)}–${num(bin.to)}: ${num(bin.count)}`" />
            </div>
            <div class="range muted"><span>{{ num(selected.min) }}</span><span>{{ num(selected.max) }}</span></div>
            <figcaption class="muted">{{ t('median {0}', [num(selected.median)]) }}</figcaption>
          </figure>
          <ul v-else-if="selected.categories?.length" class="category-counts">
            <li v-for="category in selected.categories" :key="category.value"><span>{{ category.value }}</span><strong>{{ num(category.count) }}</strong></li>
          </ul>
          <dl class="indicators">
            <div v-if="selected.numeric"><dt>{{ t('mean') }}</dt><dd>{{ num(selected.mean) }}</dd></div>
            <div v-if="selected.numeric"><dt>{{ t('std') }}</dt><dd>{{ num(selected.std) }}</dd></div>
            <div><dt>{{ t('unique') }}</dt><dd>{{ num(selected.unique) }}</dd></div>
            <div><dt>{{ t('missing') }}</dt><dd>{{ num(selected.missing) }}</dd></div>
          </dl>
        </UiCard>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dataset-preview { display: grid; gap: var(--space-4); min-width: 0; font-family: var(--font); container-type: inline-size; }
.preview-toolbar { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: end; }
.dimensions { margin: 0 auto 0 0; align-self: center; }
.sample { margin: 0; }
.column-picker { display: flex; gap: var(--space-2); min-width: 0; overflow-x: auto; padding-block-end: var(--space-2); }
.column-picker .column-option {
  display: grid;
  gap: var(--space-2);
  flex: 1 0 150px;
  min-width: 0;
  padding: var(--space-3);
  text-transform: none;
  letter-spacing: normal;
  text-align: start;
  white-space: normal;
  justify-content: stretch;
}
.column-option[aria-pressed="true"] { background: var(--color-accent-soft); border-color: var(--color-accent); }
.column-head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); }
.column-head strong { min-width: 0; overflow-wrap: anywhere; font-family: var(--mono); }
.column-head .tag { flex: none; }
.column-counts { font-size: var(--text-xs); }
.mini-bars, .hist-bars { display: flex; align-items: end; gap: 3px; }
.mini-bars { height: 26px; }
.hist-bars { height: 116px; border-bottom: var(--border-width) solid var(--border); }
.mini-bars > span, .hist-bars > span { flex: 1; border-radius: 3px 3px 0 0; background: var(--color-accent); }
.column-option[aria-pressed="false"] .mini-bars > span { background: var(--faint); opacity: 0.5; }
.preview-grid, .table-panel { display: grid; min-width: 0; gap: var(--space-3); align-content: start; }
.table-scroll { min-width: 0; max-height: 420px; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius-lg); }
.data-table { width: 100%; border-collapse: separate; border-spacing: 0; font: var(--text-sm) var(--mono); }
.data-table th, .data-table td { border-bottom: 1px solid var(--divider); padding: var(--space-1) var(--space-3); text-align: start; min-width: 56px; }
.data-table td { max-width: 36ch; overflow-wrap: anywhere; }
.data-table thead { position: sticky; top: 0; background: var(--surface); color: var(--muted); z-index: 1; }
.data-table thead th { white-space: nowrap; }
.data-table .numeric { text-align: end; }
.data-table .picked { background: var(--color-accent-soft); }
.data-table .picked.numeric, .data-table thead .picked { color: var(--color-accent-ink); }
.compact .data-table :is(th, td):first-child { width: 1%; }
.compact .data-table .numeric { text-align: start; }
.pagination { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.column-detail { display: grid; gap: var(--space-3); padding: var(--space-4); align-self: start; min-width: 0; }
.column-detail .column-head strong { color: var(--color-accent-ink); font-size: var(--text-lg); }
.hist { margin: 0; display: grid; gap: var(--space-2); }
.range { display: flex; justify-content: space-between; font: var(--text-xs) var(--mono); }
.category-counts { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.category-counts li { display: flex; justify-content: space-between; gap: var(--space-2); overflow-wrap: anywhere; }
.indicators { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); margin: 0; }
.indicators dt { color: var(--muted); font-size: var(--text-xs); font-weight: var(--weight-bold); }
.indicators dd { margin: 0; font: var(--weight-bold) var(--text-base) var(--mono); overflow-wrap: anywhere; }
@container (min-width: 680px) {
  .dataset-preview:not(.compact) .preview-grid { grid-template-columns: minmax(0, 2.3fr) minmax(220px, 1fr); }
}
</style>
