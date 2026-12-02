<script setup lang="ts">
import { t } from '../lib/i18n.ts'
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { fileBadge, fileLanguage } from '../lib/sandbox-file-types.ts'
import { useSandboxWorkspace } from '../composables/useSandboxWorkspace.ts'
import { allTestsPassed } from '../lib/runner.ts'
import { play } from '../lib/sfx.ts'
import CodeEditor from './CodeEditor.vue'
import Terminal from './Terminal.vue'
import Markdown from './Markdown.vue'
import Icon from './Icon.vue'
import TestDiagnosis from './exercises/TestDiagnosis.vue'
import SandboxFileExplorer from './sandbox/SandboxFileExplorer.vue'
import ProjectPreview from './sandbox/ProjectPreview.vue'
import { projectT } from '../lib/project-i18n.ts'
import MlCharts from './sandbox/MlCharts.vue'
import MlData from './sandbox/MlData.vue'
import MlTraining from './sandbox/MlTraining.vue'
import { trainingFromOutput } from '../lib/csv.ts'
import type { PropType } from 'vue'
import type { CodeIssue, TestRun, WorkspaceFile } from '../domain.ts'
import type { BrowserCheck } from '../lib/project-checks.ts'
import { UiButton, UiSpinner, UiTabs } from './ui/index.ts'

const props = defineProps({
  wsId: { type: String, required: true },
  language: { type: String, required: true },
  seedFiles: { type: Array as PropType<WorkspaceFile[]>, default: () => [] }, // Starter files and tests, each with path and content.
  testCommand: { type: String, default: '' },
  testPaths: { type: Array as PropType<string[]>, default: () => [] },
  mainFile: { type: String, default: '' },
  issues: { type: Array as PropType<CodeIssue[]>, default: () => [] }, // [{file, line, ...}]
  review: { type: Object, default: null }, // { summary } albo null
  busy: Boolean,
  providerName: { type: String, default: 'Claude' },
  envLabel: { type: String, default: '' },
  runLabel: { type: String, default: '' },
  projectChecks: { type: Array as PropType<BrowserCheck[]>, default: undefined },
  previewCovered: Boolean,
})
const emit = defineEmits(['update:issues', 'run', 'submit'])

const {
  phase, progress, error, saveError, environment, scriptCommand, tree, tabs, active, files, activeFile,
  isTest, open, openFile, closeTab, edit, save, flush, execute, refresh, createFile, userFiles,
} = useSandboxWorkspace(props)

const isProject = computed(() => !!props.projectChecks)
const panel = shallowRef(isProject.value ? 'preview' : 'terminal')
const running = shallowRef<'tests' | 'script' | 'preview' | null>(null)
let pendingRun: Promise<TestRun> | null = null
const run = shallowRef<TestRun | null>(null)
const cursor = shallowRef({ line: 1, col: 1 })
const terminal = useTemplateRef('terminal')
const projectPreview = useTemplateRef('projectPreview')
let previewStarted = false

const diagnosisCode = computed(() => {
  const path = active.value && !isTest(active.value) ? active.value : props.mainFile
  return files[path]?.content || ''
})
const passed = computed(() => run.value?.results?.filter((r) => r.ok).length || 0)
const total = computed(() => run.value?.results?.length || 0)
const hasScript = computed(() => !!scriptCommand.value)
const script = shallowRef<TestRun | null>(null)
const scriptRunning = computed(() => running.value === 'script')
const testRunning = computed(() => running.value === 'tests')
const training = computed(() => {
  const logged = script.value?.artifacts?.training || []
  return logged.length ? logged : trainingFromOutput(script.value?.output)
})

const panelTabs = computed(() => {
  const results = props.testPaths.length || hasScript.value || isProject.value ? t('Tests') : t('Output')
  return [
    ...(isProject.value ? [{ value: 'preview', label: t('Preview') }] : []),
    { value: 'terminal', label: 'Terminal' },
    { value: 'tests', label: total.value ? `${results} ${passed.value}/${total.value}` : results },
    ...(hasScript.value ? [
      { value: 'output', label: t('Output') },
      { value: 'charts', label: t('Charts') },
      { value: 'training', label: t('Training') },
      { value: 'data', label: t('Data') },
    ] : []),
    ...(props.review !== undefined && props.testPaths.length ? [{ value: 'review', label: `Review ${props.providerName}` }] : []),
  ]
})

async function runScript() {
  if (!hasScript.value || !props.mainFile || running.value || phase.value !== 'ready') return
  if (!['charts', 'training', 'data', 'output'].includes(panel.value)) panel.value = 'output'
  const quotedPath = "'" + props.mainFile.replaceAll("'", "'\"'\"'") + "'"
  script.value = await startRun('script', `${scriptCommand.value} ${quotedPath}`)
  if (panel.value !== 'output' || script.value.exitCode !== 0) return
  if (script.value.artifacts?.figures.length) panel.value = 'charts'
  else if (training.value.length) panel.value = 'training'
}

function startRun(kind: 'tests' | 'script', command: string) {
  running.value = kind
  pendingRun = execute(command, kind === 'script' ? { artifacts: true } : { parse: true })
    .catch((error: Error) => ({ results: [], compileError: error.message, output: '', exitCode: -1 }))
    .finally(() => {
      running.value = null
      pendingRun = null
    })
  return pendingRun
}
const activeIssues = computed(() =>
  props.issues
    .map((i, idx) => ({ ...i, idx }))
    .filter((i) => (i.file || props.mainFile) === active.value),
)

async function runTests() {
  // Assessment can request tests while the learner's script is still running.
  if (scriptRunning.value) await pendingRun
  if (running.value === 'preview') await pendingRun
  if (testRunning.value) return pendingRun
  if (!props.testCommand && !isProject.value) return null
  if (phase.value !== 'ready') return run.value
  panel.value = 'tests'
  run.value = await (isProject.value ? runProject('tests') : startRun('tests', props.testCommand))
  emit('run', run.value)
  return run.value
}

function runProject(kind: 'preview' | 'tests') {
  if (!projectPreview.value) return Promise.resolve(null)
  previewStarted = true
  running.value = kind
  pendingRun = flush()
    .then(() => projectPreview.value?.run(kind === 'tests' ? props.projectChecks : undefined))
    .catch((failure) => ({ results: [], compileError: String(failure.message || failure), exitCode: -1 }))
    .finally(() => {
      running.value = null
      pendingRun = null
    })
  return pendingRun
}

function refreshProject() {
  if (running.value || phase.value !== 'ready') return
  void runProject('preview')
}

watch(() => [phase.value, panel.value], () => {
  if (window.thinklingProjectPreview && isProject.value && panel.value === 'preview' && !previewStarted) refreshProject()
}, { flush: 'post' })

async function runTestsClick() {
  const r = await runTests()
  if (!r || props.busy) return
  allTestsPassed(r) ? play('sparkle') : play('pop', 0.6)
}

function runInTerminal() {
  panel.value = 'terminal'
  flush().then(() => setTimeout(() => terminal.value?.run(props.testCommand), 50))
}

async function reset() {
  if (running.value || !confirm(t('Restore the starter files? This discards your changes to this exercise.'))) return
  run.value = null
  script.value = null
  previewStarted = false
  await open(true)
}

function removeIssue(idx) {
  emit('update:issues', props.issues.filter((_, i) => i !== idx))
}

// Store the resizable terminal panel height locally.
const savedPanelHeight = shallowRef(Number(safeGet('dl-panel-h')))
const panelH = computed(() => savedPanelHeight.value || (hasScript.value ? 375 : 260))
function safeGet(k) {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
let endDrag
function startDrag(e) {
  endDrag?.()
  const startY = e.clientY
  const startH = panelH.value
  const max = Math.max(200, (e.target.closest('.ide')?.clientHeight || 700) - 160)
  const move = (ev) => (savedPanelHeight.value = Math.min(max, Math.max(110, startH + (startY - ev.clientY))))
  endDrag = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', endDrag)
    endDrag = undefined
    try {
      localStorage.setItem('dl-panel-h', String(panelH.value))
    } catch {}
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', endDrag)
}

onBeforeUnmount(() => endDrag?.())

defineExpose({ runTests, userFiles, showReview: () => (panel.value = 'review') })
</script>

<template>
  <section class="ide" :class="{ 'script-ready': hasScript && phase === 'ready' }">
    <div v-if="phase !== 'ready'" class="overlay">
      <template v-if="phase === 'opening'">
        <UiSpinner />
        <strong>{{ t('Preparing the environment') }} {{ environment || language }}</strong>
        <code class="prog">{{ progress }}</code>
      </template>
      <template v-else>
        <strong style="color: var(--red-light)">{{ t('Couldn\'t start the container') }}</strong>
        <code class="prog">{{ error }}</code>
        <UiButton variant="primary" size="sm" @click="open(false)">{{ t('Try again') }}</UiButton>
      </template>
    </div>

    <UiTabs
      v-model="active"
      class="tabs"
      variant="file"
      closable
      :tabs="tabs.map((path) => ({ value: path, label: path.split('/').pop() || path }))"
      :label="t('Open files')"
      :close-label="(tab) => t('Close {0}', [tab.label])"
      @close="closeTab"
    >
      <template #tab="{ tab }">
        <span class="ext">{{ fileBadge(tab.value) }}</span>{{ tab.label }}
        <span v-if="files[tab.value]?.dirty" class="dirty" :title="t('Unsaved')" />
      </template>
    </UiTabs>

    <div class="body">
      <SandboxFileExplorer
        :entries="tree"
        :active="active"
        :is-test="isTest"
        :create-file="createFile"
        @open="openFile"
        @refresh="refresh"
      />

      <div class="editor">
        <CodeEditor
          v-if="activeFile"
          :key="active"
          keep-model
          :model-value="activeFile.content"
          :language="fileLanguage(active)"
          :file-name="active"
          :uid="wsId"
          :issues="activeIssues"
          :read-only="busy || (isProject && isTest(active))"
          :provider-name="providerName"
          @update:model-value="edit(active, $event)"
          @cursor="cursor = $event"
          @save="save(active)"
          @submit="isProject && emit('submit')"
          @apply="(i) => removeIssue(activeIssues[i]?.idx)"
          @dismiss="(i) => removeIssue(activeIssues[i]?.idx)"
        />
        <div v-else class="empty muted">{{ t('Select a file from the tree on the left.') }}</div>
      </div>
    </div>

    <div class="panel" :style="{ height: `${panelH}px` }">
      <div class="drag" :title="t('Drag to resize')" @mousedown.prevent="startDrag" />
      <UiTabs v-model="panel" class="ptabs" :tabs="panelTabs" :label="t('Results')">
        <template #end>
        <span class="grow" />
        <UiButton class="pbtn" size="sm" :disabled="!!running" :title="t('Restore starter files')" @click="reset"><Icon name="refresh" :size="14" :stroke="2.4" />{{ t('Starter files') }}</UiButton>
        <UiButton v-if="testCommand" class="pbtn" size="sm" :disabled="!!running" :title="t('Enter the test command in the terminal')" @click="runInTerminal">{{ t('$ in terminal') }}</UiButton>
        <UiButton v-if="hasScript && mainFile" class="pbtn run run-script" size="sm" variant="ghost-green" :loading="scriptRunning" :disabled="!!running || phase !== 'ready'" @click="runScript">
          ▶ {{ t('Run {0}', [mainFile]) }}
        </UiButton>
        <UiButton v-if="testCommand || isProject" class="pbtn run" size="sm" variant="ghost-green" :loading="testRunning" :disabled="!!running || phase !== 'ready'" @click="runTestsClick">
          ▶ {{ runLabel || (isProject ? projectT('Run browser checks') : t('Run tests')) }}
        </UiButton>
        </template>
      </UiTabs>
      <div class="pbody">
        <Terminal v-if="phase === 'ready'" v-show="panel === 'terminal'" ref="terminal" :ws-id="wsId" :active="panel === 'terminal'" class="termbox" />
        <ProjectPreview v-if="isProject" v-show="panel === 'preview'" ref="projectPreview" :workspace="wsId"
          :visible="panel === 'preview' && phase === 'ready'" :covered="previewCovered" :busy="!!running || phase !== 'ready'"
          @refresh="refreshProject" />
        <div v-if="panel === 'tests'" class="list">
          <code v-if="testCommand" class="cmd">$ {{ testCommand }}</code>
          <span v-if="testRunning" class="muted">{{ isProject ? projectT('Building the project…') : t('Running in the container…') }}</span>
          <span v-else-if="!run" class="muted">{{ isProject ? projectT('Run browser checks') : t('Click “Run tests” or run them in the terminal.') }}</span>
          <template v-else>
            <TestDiagnosis :run="run" :code="diagnosisCode" />
            <span v-for="(r, i) in run.results" :key="i" :class="r.ok ? 'good' : 'bad'">{{ r.ok ? '✓' : '✗' }} {{ r.name }}<template v-if="!r.ok"> — {{ r.error }}</template></span>
            <pre v-if="run.compileError || !run.results.length" class="raw">{{ run.compileError || run.output }}</pre>
            <details v-else class="rawd"><summary>{{ t('Full output') }}</summary><pre class="raw">{{ run.output }}</pre></details>
          </template>
        </div>
        <template v-if="hasScript">
          <div v-if="panel === 'output'" class="list">
            <code class="cmd">$ {{ scriptCommand }} {{ mainFile }}</code>
            <span v-if="scriptRunning" class="muted">{{ t('Running in the container…') }}</span>
            <span v-else-if="!script" class="muted">{{ t('Click “Run {0}” to execute the script.', [mainFile]) }}</span>
            <template v-else>
              <pre class="raw">{{ script.compileError || script.output || t('(no output)') }}</pre>
              <span :class="script.exitCode === 0 ? 'good' : 'bad'">{{ script.timedOut ? t('Stopped: the script ran too long.') : t('exit code {0}', [script.exitCode]) }}</span>
            </template>
          </div>
          <div v-else-if="panel === 'charts'" class="list"><MlCharts :artifacts="script?.artifacts ?? null" :running="scriptRunning" /></div>
          <div v-else-if="panel === 'training'" class="list"><MlTraining :rows="training" :running="scriptRunning" :ran="!!script" /></div>
          <div v-else-if="panel === 'data'" class="list"><MlData :ws-id="wsId" :entries="tree" :tables="script?.artifacts?.tables ?? []" /></div>
        </template>
        <div v-if="panel === 'review'" class="list">
          <span v-if="busy" class="muted">{{ t('{0} is reviewing…', [providerName]) }}</span>
          <Markdown v-else-if="review?.summary" :src="review.summary" class="review" />
          <span v-else class="muted">{{ t('Review appears after you choose “Check with {0}”.', [providerName]) }}</span>
        </div>
      </div>
    </div>

    <div v-if="saveError" class="save-error" role="alert">{{ t('Couldn\'t save the file.') }} {{ saveError }}</div>
    <div class="status">
      <span>{{ environment }} · {{ active || '—' }} · Ln {{ cursor.line }}, Col {{ cursor.col }}</span>
      <span>{{ t('● Docker · no network · /workspace') }}</span>
    </div>
  </section>
</template>

<style scoped>
.ide {
  position: relative;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-deep);
  border: 2px solid var(--border);
  border-bottom-width: 5px;
  border-radius: 18px;
  overflow: hidden;
}
.ide.script-ready {
  box-shadow: 0 8px 24px -18px var(--color-accent);
}
.overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  background: rgba(15, 18, 20, 0.94);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
.prog {
  font-size: 12px;
  color: var(--muted);
  max-width: 80%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.tabs {
  min-height: 44px;
}
.ext {
  color: #ffcb6b;
  font-weight: 700;
  font-size: 11px;
}
.dirty {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--text-3);
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.editor {
  flex: 1;
  min-width: 0;
  position: relative;
}
.editor :deep(.ce) {
  position: absolute;
  inset: 0;
  min-height: 0;
}
.empty {
  padding: 24px;
  font-weight: 700;
}
.panel {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  border-top: 2px solid var(--divider);
  background: #0b0d0f;
}
.drag {
  position: absolute;
  top: -5px;
  left: 0;
  right: 0;
  height: 8px;
  cursor: row-resize;
  z-index: 5;
}
.drag:hover {
  background: linear-gradient(transparent 3px, var(--mint) 3px, var(--mint) 5px, transparent 5px);
}
.ptabs {
  padding: 0 10px;
  background: #13161a;
}
.grow {
  flex: 1;
}
.pbtn {
  gap: var(--space-2);
  background: var(--surface);
  border-bottom-width: var(--border-width);
  border-radius: var(--radius-sm);
  padding: var(--space-1) var(--space-2);
  font-size: var(--text-xs);
  color: var(--text-3);
  font-family: var(--mono);
}
.pbtn.run {
  color: var(--color-success-ink);
  font-family: var(--font);
  font-weight: var(--weight-black);
  letter-spacing: var(--tracking-button);
  text-transform: uppercase;
}
.pbody {
  flex: 1;
  min-height: 0;
  position: relative;
}
.termbox {
  position: absolute;
  inset: 0;
}
.list {
  position: absolute;
  inset: 0;
  overflow: auto;
  padding: 10px 16px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-family: var(--mono);
  font-size: 13px;
}
.cmd {
  color: var(--muted);
  font-size: 12px;
}
.good {
  color: var(--green-light);
}
.bad {
  color: var(--red-light);
}
.raw {
  margin: 4px 0 0;
  color: var(--text-3);
  font-size: 12px;
  white-space: pre-wrap;
}
.rawd summary {
  cursor: pointer;
  color: var(--muted);
  font-size: 12px;
}
.review {
  font-family: var(--font);
  font-size: 15px;
  color: var(--text-2);
}
.status {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  justify-content: space-between;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
  padding: 5px 16px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
}
.script-ready .status {
  border-top-color: var(--color-accent-border);
  background: linear-gradient(90deg, color-mix(in srgb, var(--color-accent) 12%, var(--color-accent-soft)), var(--color-accent-soft) 55%);
  color: var(--color-accent-ink);
}
.save-error {
  padding: 6px 16px;
  color: var(--red-light);
  overflow-wrap: anywhere;
}
</style>
