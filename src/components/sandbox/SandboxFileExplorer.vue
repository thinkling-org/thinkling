<script setup lang="ts">
import { t } from '../../lib/i18n.ts'
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue'
import { fileBadge } from '../../lib/sandbox-file-types.ts'
import { isCsvFile } from '../../lib/csv.ts'
import type { PropType } from 'vue'
import type { WorkspaceEntry } from '../../domain.ts'
import Icon from '../Icon.vue'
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
const fileList = useTemplateRef<HTMLElement>('fileList')
const expanded = shallowRef(new Set<string>())
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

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

function parentPath(path: string) {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function toggleFolder(path: string) {
  const folders = new Set(expanded.value)
  if (folders.has(path)) folders.delete(path)
  else folders.add(path)
  expanded.value = folders
}

watch(() => props.active, async (path) => {
  const folders = new Set(expanded.value)
  for (let parent = parentPath(path); parent; parent = parentPath(parent)) folders.add(parent)
  expanded.value = folders
  await nextTick()
  const list = fileList.value
  const row = list?.querySelector('[aria-current="true"]')
  if (!row) return
  const bounds = list.getBoundingClientRect()
  const selection = row.getBoundingClientRect()
  if (selection.top < bounds.top) list.scrollTop += selection.top - bounds.top
  else if (selection.bottom > bounds.bottom) list.scrollTop += selection.bottom - bounds.bottom
}, { immediate: true })

const childrenByPath = computed(() => {
  const entries = new Map(props.entries.map((entry) => [entry.path, entry]))
  for (const { path } of props.entries) {
    for (let parent = parentPath(path); parent && !entries.has(parent); parent = parentPath(parent)) {
      entries.set(parent, { path: parent, dir: true, size: 0 })
    }
  }
  const children = new Map<string, (WorkspaceEntry & { name: string })[]>()
  for (const entry of entries.values()) {
    const parent = parentPath(entry.path)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push({ ...entry, name: entry.path.slice(parent ? parent.length + 1 : 0) })
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name))
  }
  return children
})

function fileIcon(path: string) {
  const badge = fileBadge(path)
  if (badge !== '·') return { badge }
  if (/\.(svg|png|jpe?g|gif|webp|ico)$/i.test(path)) return { icon: 'file-image' }
  if (/\.(wav|mp3|ogg|flac|m4a)$/i.test(path)) return { icon: 'volume' }
  return { icon: 'file' }
}

const visibleFiles = computed(() => {
  const rows: (WorkspaceEntry & { name: string; depth: number; open: boolean; test: boolean; badge?: string; icon?: string })[] = []
  function visit(parent: string, depth: number) {
    for (const entry of childrenByPath.value.get(parent) ?? []) {
      const open = entry.dir && !entry.skipped && expanded.value.has(entry.path)
      rows.push({ ...entry, depth, open, test: !entry.dir && props.isTest(entry.path), ...(!entry.dir && fileIcon(entry.path)) })
      if (open) visit(entry.path, depth + 1)
    }
  }
  visit('', 0)
  return rows
})
</script>

<template>
  <aside class="tree" :aria-label="t('Files')">
    <div class="tree-h">
      <span>{{ t('Files') }}</span>
      <UiIconButton ref="createButton" class="tb" size="sm" :label="t('New file')" :disabled="creating" :aria-expanded="naming" @click="startCreate">+</UiIconButton>
      <UiIconButton class="tb" icon="refresh" size="sm" :icon-size="13" :label="t('Refresh')" @click="emit('refresh')" />
      <UiIconButton class="tb" icon="collapse-folders" size="sm" :icon-size="14" :label="t('Collapse all folders')" :disabled="!visibleFiles.some((entry) => entry.open)" @click="expanded = new Set()" />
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
    <div ref="fileList" class="tree-list">
      <UiButton
        v-for="entry in visibleFiles"
        :key="entry.path"
        variant="link"
        class="node"
        :class="{ dir: entry.dir, on: entry.path === active, csv: !entry.dir && isCsvFile(entry.path) }"
        :style="{ '--depth': entry.depth }"
        :disabled="entry.skipped"
        :aria-current="entry.path === active ? 'true' : undefined"
        :aria-expanded="entry.dir && !entry.skipped ? entry.open : undefined"
        :title="entry.path"
        @click="entry.dir ? toggleFolder(entry.path) : emit('open', entry.path)"
      >
        <span class="disclosure" aria-hidden="true">
          <Icon v-if="entry.dir && !entry.skipped" name="chevron-right" :size="12" :class="{ expanded: entry.open }" />
        </span>
        <span class="ni" :data-mark="entry.badge || entry.icon" aria-hidden="true">
          <Icon v-if="entry.dir" name="folder" :size="15" />
          <Icon v-else-if="entry.icon" :name="entry.icon" :size="14" />
          <template v-else>{{ entry.badge }}</template>
        </span>
        <span class="nn">{{ entry.name }}{{ entry.skipped ? '/…' : '' }}</span>
        <UiTag v-if="entry.test" class="tt" tone="green">test</UiTag>
      </UiButton>
    </div>
  </aside>
</template>

<style scoped>
.tree {
  --tree-indent: clamp(8px, 1.15vw, 13px);
  --tree-inset: 7px;
  width: clamp(134px, 22%, 224px);
  flex: none;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border);
  background: var(--surface-2);
}
.tree-h {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 9px 5px 6px 11px;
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
.tree-list {
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding-bottom: 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--border) transparent;
}
.node {
  position: relative;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  padding: 3px 6px 3px calc(var(--tree-inset) + var(--depth) * var(--tree-indent));
  background: none;
  border: none;
  text-align: left;
  font-family: var(--font);
  font-size: 12.5px;
  font-weight: var(--weight-medium);
  color: var(--text-3);
  cursor: pointer;
}
.node::before {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: calc(var(--tree-inset) + 5px);
  width: calc(var(--depth) * var(--tree-indent));
  background: repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px var(--tree-indent));
  pointer-events: none;
}
.node:focus-visible {
  outline: 1px solid var(--mint);
  outline-offset: -2px;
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
  color: var(--text-2);
  font-weight: var(--weight-bold);
}
.node:disabled {
  cursor: default;
}
.disclosure {
  flex: none;
  width: 12px;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.disclosure .expanded {
  transform: rotate(90deg);
}
.ni {
  display: grid;
  place-items: center;
  width: 20px;
  flex: none;
  font-size: 10px;
  font-weight: var(--weight-bold);
  color: var(--muted);
}
.node.dir .ni {
  color: var(--color-warning-ink);
}
.ni[data-mark='JS'], .ni[data-mark='{}'] { color: var(--color-warning-ink); }
.ni[data-mark='TS'], .ni[data-mark='PY'], .ni[data-mark='MD'] { color: #8dbffc; }
.ni[data-mark='VUE'] { color: var(--mint-light); }
.ni[data-mark='PHP'], .ni[data-mark='volume'], .ni[data-mark='file-image'] { color: #c4a8f3; }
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
@media (max-width: 520px) {
  .tree {
    width: clamp(112px, 32%, 134px);
  }
  .tree-h {
    padding-inline: 5px 3px;
  }
  .node {
    gap: 3px;
  }
}
</style>
