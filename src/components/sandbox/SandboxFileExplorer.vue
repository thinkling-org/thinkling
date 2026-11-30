<script setup lang="ts">
import { t } from '../../lib/i18n.ts'
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue'
import { fileBadge } from '../../lib/sandbox-file-types.ts'
import { isCsvFile } from '../../lib/csv.ts'
import type { PropType } from 'vue'
import type { WorkspaceEntry } from '../../domain.ts'
import { UiButton, UiIconButton, UiInput, UiTag } from '../ui/index.ts'

const props = defineProps({
  entries: { type: Array as PropType<WorkspaceEntry[]>, required: true },
  active: { type: String, required: true },
  isTest: { type: Function, required: true },
  createFile: { type: Function as PropType<(path: string) => Promise<void>>, required: true },
})
const emit = defineEmits(['open', 'refresh'])
const naming = shallowRef(false)
const name = shallowRef('')
const creating = shallowRef(false)
const error = shallowRef('')
const nameInput = useTemplateRef('nameInput')
const createButton = useTemplateRef('createButton')

async function startCreate() {
  naming.value = true
  await nextTick()
  nameInput.value?.focus()
}

function cancelCreate() {
  if (creating.value) return
  naming.value = false
  name.value = ''
  error.value = ''
  createButton.value?.focus()
}

async function submitCreate() {
  if (creating.value || !name.value.trim()) return
  creating.value = true
  error.value = ''
  try {
    await props.createFile(name.value.trim())
    creating.value = false
    cancelCreate()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('Could not create the file')
    creating.value = false
    await nextTick()
    nameInput.value?.focus()
  }
}

const visibleFiles = computed(() => {
  const collapsed = props.entries.filter((entry) => entry.dir && entry.skipped).map((entry) => entry.path + '/')
  return props.entries
    .filter((entry) => !collapsed.some((dir) => entry.path.startsWith(dir)))
    .map((entry) => {
      const segments = entry.path.split('/')
      return { ...entry, name: segments.at(-1), depth: segments.length - 1, test: !entry.dir && props.isTest(entry.path) }
    })
})
</script>

<template>
  <aside class="tree" :aria-label="t('Files')">
    <div class="tree-h">
      <span>{{ t('Files') }}</span>
      <UiIconButton ref="createButton" class="tb" size="sm" :label="t('New file')" :disabled="creating" :aria-expanded="naming" @click="startCreate">+</UiIconButton>
      <UiIconButton class="tb" icon="refresh" size="sm" :icon-size="13" :label="t('Refresh')" @click="emit('refresh')" />
    </div>
    <form v-if="naming" class="new-file" :aria-label="t('New file')" :aria-busy="creating" @submit.prevent="submitCreate" @keydown.esc.stop.prevent="cancelCreate">
      <label>
        {{ t('File path') }}
        <UiInput ref="nameInput" v-model="name" class="file-input" :disabled="creating" :aria-invalid="!!error" autocomplete="off" spellcheck="false" @input="error = ''" />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="new-file-actions">
        <UiButton class="file-action" type="submit" size="sm" variant="primary" :disabled="creating || !name.trim()">{{ t('Create file') }}</UiButton>
        <UiButton class="file-action" size="sm" :disabled="creating" @click="cancelCreate">{{ t('Cancel') }}</UiButton>
      </div>
    </form>
    <UiButton
      v-for="entry in visibleFiles"
      :key="entry.path"
      variant="link"
      class="node"
      :class="{ dir: entry.dir, on: entry.path === active, csv: !entry.dir && isCsvFile(entry.path) }"
      :style="{ paddingLeft: `${10 + entry.depth * 12}px` }"
      :disabled="entry.dir"
      :aria-current="entry.path === active ? 'true' : undefined"
      :title="entry.path"
      @click="emit('open', entry.path)"
    >
      <span class="ni">{{ entry.dir ? '▾' : fileBadge(entry.path) }}</span>
      <span class="nn">{{ entry.name }}{{ entry.dir && entry.skipped ? '/…' : '' }}</span>
      <UiTag v-if="entry.test" class="tt" tone="green">test</UiTag>
    </UiButton>
  </aside>
</template>

<style scoped>
.tree {
  width: clamp(104px, 17vw, 176px);
  flex: none;
  border-right: 1px solid var(--border);
  background: var(--surface-2);
  overflow-y: auto;
  padding-bottom: 8px;
}
.tree-h {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 8px 8px 12px;
  font-size: 13px;
  font-weight: 800;
  color: var(--muted);
}
.tree-h span {
  flex: 1;
}
.tb {
  font-size: 16px;
  font-weight: 700;
}
.new-file {
  padding: 4px 8px 12px;
  font-size: 12px;
  color: var(--text-3);
}
.new-file label {
  display: grid;
  gap: 6px;
}
.file-input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: var(--space-2);
  border-radius: var(--radius-xs);
  font-family: var(--mono);
  font-size: var(--text-xs);
}
.new-file p {
  color: var(--red);
  overflow-wrap: anywhere;
  margin: 6px 0;
}
.new-file-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}
.file-action {
  padding: var(--space-1) var(--space-2);
  font-size: var(--text-xs);
  letter-spacing: normal;
  text-transform: none;
}
.node {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  padding-bottom: 4px;
  padding-right: 8px;
  background: none;
  border: none;
  text-align: left;
  font-family: var(--mono);
  font-size: 12.5px;
  font-weight: var(--weight-medium);
  color: var(--text-3);
  cursor: pointer;
}
.node:not(.on):hover:not(:disabled) {
  background: var(--surface);
  color: var(--text-3);
}
.node.on {
  background: var(--mint-soft);
  color: var(--mint-light);
  box-shadow: inset 2px 0 var(--mint);
}
.node.csv:not(.on) {
  background: color-mix(in srgb, var(--color-accent-soft) 55%, var(--surface-2));
}
.node.csv:not(.on):hover {
  background: var(--color-accent-soft);
}
.node.dir {
  color: var(--muted);
  cursor: default;
}
.ni {
  width: 26px;
  flex: none;
  font-size: 10px;
  font-weight: 700;
  color: var(--color-warning-ink);
  text-align: center;
}
.node.dir .ni {
  color: var(--muted);
}
.node.csv .ni {
  color: var(--color-accent-ink);
}
.nn {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tt {
  font-size: 10px;
  font-family: var(--font);
  padding: 0 var(--space-1);
}
</style>
