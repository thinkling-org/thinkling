<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import type { PropType } from 'vue'
import BrowserCodeWorkspace from './BrowserCodeWorkspace.vue'
import CodeTaskBrief from './CodeTaskBrief.vue'
import SandboxIDE from '../SandboxIDE.vue'
import { RUNNABLE } from '../../lib/runner.ts'
import { wsIdFor } from '../../lib/sandbox.ts'
import { mergeFiles } from '../../lib/workspace-files.ts'
import { usesProjectPreview, usesSandbox } from '../../lib/project-exercise.ts'
import { useApp } from '../../stores/app.ts'
import type { CodeIssue, Exercise } from '../../domain.ts'

const props = defineProps({
  exercise: { type: Object as PropType<Exercise>, required: true },
  result: { type: Object, default: null },
  busy: Boolean,
  previewCovered: Boolean,
})
const solution = defineModel({ type: String, default: '' })
const issues = defineModel<CodeIssue[]>('issues', { default: () => [] })
const emit = defineEmits(['submit'])
const app = useApp()

const LANGUAGES = {
  javascript: { label: 'JavaScript', ext: 'js' },
  typescript: { label: 'TypeScript', ext: 'ts' },
  vue: { label: 'Vue', ext: 'vue' },
  python: { label: 'Python', ext: 'py' },
  go: { label: 'Go', ext: 'go' },
  rust: { label: 'Rust', ext: 'rs' },
  java: { label: 'Java', ext: 'java' },
  csharp: { label: 'C#', ext: 'cs' },
  cpp: { label: 'C++', ext: 'cpp' },
}

const language = computed(() => (props.exercise.codeLanguage || app.plan?.language || 'javascript').toLowerCase())
const languageLabel = computed(() => LANGUAGES[language.value]?.label || language.value)
const ext = computed(() => LANGUAGES[language.value]?.ext || 'txt')
const fileName = computed(() => props.exercise.fileName || `solution.${ext.value}`)
const providerName = computed(() => app.settings.provider === 'codex' ? 'Codex' : 'Claude')
const sandboxMode = computed(() => usesSandbox(props.exercise.runtime))
const seedFiles = computed(() => mergeFiles(props.exercise.files, props.exercise.testFiles))
const testPaths = computed(() => (props.exercise.testFiles || []).map((file) => file.path))
const mainFile = computed(() => props.exercise.fileName || props.exercise.files?.[0]?.path || '')
const review = computed(() => props.result?.data || null)

const lastRun = shallowRef(null)
const browser = useTemplateRef('browser')
const sandbox = useTemplateRef('sandbox')
watch(() => props.exercise.id, () => { lastRun.value = null })

defineExpose({
  get ready() {
    return !sandboxMode.value || sandbox.value?.ready === true
  },
  get runnable() {
    return sandboxMode.value || RUNNABLE.includes(language.value)
  },
  runAll: () => sandboxMode.value ? sandbox.value?.runTests() : browser.value?.runAll(),
  getFiles: () => sandbox.value?.userFiles() ?? Promise.resolve([]),
  getChatContext: async () => ({
    files: sandboxMode.value ? await sandbox.value?.userFiles() : undefined,
    testRun: lastRun.value,
  }),
  showReview: () => sandboxMode.value ? sandbox.value?.showReview() : browser.value?.showReview(),
})
</script>

<template>
  <div class="code-exercise">
    <div class="code-workspace">
      <CodeTaskBrief
        :exercise="exercise"
        :language="language"
        :file-name="fileName"
        :run="lastRun"
        :show-solution="!!result?.solutionRevealed || (exercise.stage !== 'practice' && !!result)"
        :busy="busy"
      />
      <SandboxIDE
        v-if="sandboxMode"
        :key="exercise.id"
        ref="sandbox"
        v-model:issues="issues"
        :ws-id="wsIdFor(exercise.id)"
        :language="exercise.environment || language"
        :seed-files="seedFiles"
        :test-command="exercise.testCommand"
        :test-paths="testPaths"
        :main-file="mainFile"
        :project-checks="usesProjectPreview(exercise.runtime) ? exercise.browserChecks : undefined"
        :preview-covered="previewCovered"
        :review="review"
        :busy="busy"
        :provider-name="providerName"
        @run="lastRun = $event"
        @submit="emit('submit')"
      />
      <BrowserCodeWorkspace
        v-else
        ref="browser"
        v-model="solution"
        v-model:issues="issues"
        :exercise="exercise"
        :language="language"
        :language-label="languageLabel"
        :ext="ext"
        :file-name="fileName"
        :review="review"
        :busy="busy"
        :provider-name="providerName"
        @run="lastRun = $event"
        @submit="emit('submit')"
      />
    </div>
  </div>
</template>

<style scoped>
.code-exercise {
  container-type: inline-size;
}
.code-workspace {
  display: grid;
  grid-template-columns: minmax(235px, 1fr) minmax(0, 2.1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: clamp(12px, 1.5vw, 24px);
  height: max(520px, calc(100dvh - 190px));
}
@container (max-width: 760px) {
  .code-workspace {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto max(520px, 70dvh);
    height: auto;
  }
}
</style>
