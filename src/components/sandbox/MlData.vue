<script setup lang="ts">
// Data tab of the machine learning IDE: CSV files in the workspace and tables shown with
// thinkling.show(df). Works without running the code; statistics are computed here.
import { t } from '../../lib/i18n.ts'
import { computed, shallowRef, watch } from 'vue'
import type { PropType } from 'vue'
import { sandbox } from '../../lib/sandbox.ts'
import { isCsvFile, MAX_CSV_PREVIEW_SIZE, parseCsv } from '../../lib/csv.ts'
import type { Table } from '../../lib/csv.ts'
import type { WorkspaceEntry } from '../../domain.ts'
import DatasetPreview from './DatasetPreview.vue'

const props = defineProps({
  wsId: { type: String, required: true },
  entries: { type: Array as PropType<WorkspaceEntry[]>, default: () => [] },
  tables: { type: Array as PropType<{ name: string; csv: string }[]>, default: () => [] },
})

const sources = computed(() => [
  ...props.entries.filter((e) => !e.dir && isCsvFile(e.path) && (e.size ?? 0) <= MAX_CSV_PREVIEW_SIZE).map((e) => ({ value: `file:${e.path}`, label: e.path })),
  ...props.tables.map((table, i) => ({ value: `table:${i}`, label: t('{0} (from the run)', [table.name]) })),
])
const source = shallowRef('')
const view = shallowRef<'table' | 'stats' | 'corr'>('table')
const table = shallowRef<Table | null>(null)
const error = shallowRef('')
const loading = shallowRef(false)
const selectedFile = computed(() => source.value.startsWith('file:') ? source.value.slice(5) : '')
const selectedMtime = computed(() => selectedFile.value ? props.entries.find((e) => e.path === selectedFile.value)?.mtime : undefined)
const selectedCsv = computed(() => source.value.startsWith('table:') ? props.tables[Number(source.value.slice(6))]?.csv : undefined)

watch(sources, (list) => {
  if (!list.some((s) => s.value === source.value)) source.value = list[0]?.value ?? ''
}, { immediate: true })

watch([() => props.wsId, selectedFile, selectedMtime, selectedCsv], async ([wsId, file, , csv], _, onCleanup) => {
  let current = true
  onCleanup(() => { current = false })
  error.value = ''
  table.value = null
  loading.value = !!file
  if (!file) {
    if (csv !== undefined) table.value = parseCsv(csv)
    return
  }
  try {
    const { content } = await sandbox.read(wsId, file)
    if (current) table.value = parseCsv(content)
  } catch (err) {
    if (current) error.value = err instanceof Error ? err.message : String(err)
  } finally {
    if (current) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <div class="ml-data">
    <p v-if="!sources.length" class="status muted">{{ t('No CSV files in the workspace yet. Tables shown with thinkling.show(df) appear here after a run.') }}</p>
    <template v-else>
      <label class="pick">
        <span class="label">{{ t('Dataset') }}</span>
        <select v-model="source" class="input">
          <option v-for="item in sources" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
      </label>
      <span v-if="loading" class="status muted" role="status">{{ t('Loading…') }}</span>
      <p v-else-if="error" class="status bad" role="alert">{{ error }}</p>
      <DatasetPreview v-else-if="table" v-model:view="view" :table="table" show-dimensions />
    </template>
  </div>
</template>

<style scoped>
.ml-data { display: grid; gap: var(--space-3); font-family: var(--font); min-width: 0; }
.pick { display: grid; gap: var(--space-1); width: min(100%, 320px); }
.pick select { width: 100%; min-width: 0; }
.status { margin: 0; }
.bad { color: var(--color-danger-ink); }
</style>
