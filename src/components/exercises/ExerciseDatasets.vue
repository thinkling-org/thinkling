<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import type { WorkspaceFile } from '../../domain.ts'
import { isCompactCsvPreview, isCsvFile, MAX_CSV_PREVIEW_SIZE, parseCsv } from '../../lib/csv.ts'
import { numberFormatter, t } from '../../lib/i18n.ts'
import DatasetPreview from '../sandbox/DatasetPreview.vue'
import { UiButton, UiDialog, UiIconButton, UiTag } from '../ui/index.ts'

const props = defineProps<{ files?: WorkspaceFile[] }>()
const num = numberFormatter()
const datasets = computed(() => (props.files ?? [])
  .filter(({ path, content }) => isCsvFile(path) && content.length <= MAX_CSV_PREVIEW_SIZE)
  .map(({ path, content }) => ({ path, table: parseCsv(content) })))
const selectedPath = shallowRef('')
const selected = computed(() => datasets.value.find(({ path }) => path === selectedPath.value))
const open = shallowRef(false)

function preview(path: string) {
  selectedPath.value = path
  open.value = true
}

function dimensions({ table }: (typeof datasets.value)[number]) {
  return table.hasMoreRows
    ? t('Showing the first {0} rows.', [num(table.rows.length)])
    : t('Rows {0} · Columns {1}', [num(table.rows.length), num(table.columnCount)])
}
</script>

<template>
  <div v-if="datasets.length" class="datasets">
    <span class="label">{{ t('Dataset') }}</span>
    <UiButton v-for="dataset in datasets" :key="dataset.path" class="dataset-trigger" block aria-haspopup="dialog" @click="preview(dataset.path)">
      <UiTag tone="accent" class="csv-badge">CSV</UiTag>
      <span class="file"><strong>{{ dataset.path }}</strong><small class="muted">{{ dimensions(dataset) }}</small></span>
      <span class="preview">{{ t('Preview') }}</span>
    </UiButton>
    <UiDialog v-if="selected" v-model:open="open" class="dataset-dialog" :class="{ compact: isCompactCsvPreview(selected.table) }" :title="selected.path" :description="dimensions(selected)">
      <UiIconButton autofocus class="close" icon="x" variant="outlined" :label="t('Close')" @click="open = false" />
      <DatasetPreview v-if="open" :table="selected.table" />
      <template #actions>
        <UiButton variant="primary" @click="open = false">{{ t('Done') }}</UiButton>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.datasets { display: grid; gap: var(--space-2); min-width: 0; }
.datasets .dataset-trigger {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-start;
  background: var(--color-accent-soft);
  border-color: var(--color-accent-border);
  padding: var(--space-2);
  font: var(--weight-bold) var(--text-base) var(--font);
  text-transform: none;
  letter-spacing: normal;
  text-align: start;
  white-space: normal;
}
.csv-badge {
  flex: none;
  font-family: var(--mono);
  background: color-mix(in srgb, var(--color-accent) 15%, var(--color-accent-soft));
}
.file { display: grid; min-width: 0; flex: 1; gap: var(--space-1); overflow-wrap: anywhere; }
.file small { font-size: var(--text-xs); }
.preview { color: var(--color-accent-ink); font-size: var(--text-sm); }
.datasets .dataset-dialog {
  width: min(1160px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: clamp(var(--space-4), 2.4vw, var(--space-8));
  background: var(--bg);
}
.datasets .dataset-dialog.compact { width: min(500px, calc(100vw - 24px)); }
.dataset-dialog :deep(.ui-dialog-title) { margin: 0; padding-inline-end: var(--space-10); overflow-wrap: anywhere; }
.dataset-dialog :deep(.ui-dialog-description) { color: var(--muted); margin: var(--space-1) 0 var(--space-5); }
.dataset-dialog :deep(.ui-dialog-actions) { margin-top: var(--space-4); }
.dataset-dialog .close { position: absolute; inset-block-start: clamp(var(--space-4), 2.4vw, var(--space-8)); inset-inline-end: clamp(var(--space-4), 2.4vw, var(--space-8)); }
</style>
