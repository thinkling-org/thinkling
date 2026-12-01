import type { Exercise, WorkspaceFile } from '../domain.ts'
import { mergeFiles } from './workspace-files.ts'

export const VUE_ENVIRONMENT = 'vue-preview'
export const VUE_APP_FILE = 'src/App.vue'

export const vueDependencies = { vue: '3.5.45', 'vue-router': '4.6.5', pinia: '3.0.4' }
export const vueBuildDependencies = { vite: '6.4.6', '@vitejs/plugin-vue': '5.2.4' }
export const vuePackage = {
  name: 'thinkling-vue-exercise',
  private: true,
  type: 'module',
  scripts: { dev: 'vite --configLoader runner', build: 'vite build --configLoader runner' },
  dependencies: vueDependencies,
  devDependencies: vueBuildDependencies,
}

export const vueScaffold: WorkspaceFile[] = [
  { path: 'package.json', content: JSON.stringify(vuePackage, null, 2) + '\n' },
  { path: '.gitignore', content: 'node_modules/\ndist/\n' },
  {
    path: 'vite.config.mjs',
    content: "import { defineConfig } from 'vite'\nimport vue from '@vitejs/plugin-vue'\n\nexport default defineConfig({ plugins: [vue()] })\n",
  },
  {
    path: 'index.html',
    content: `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Vue exercise</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`,
  },
  {
    path: 'src/main.js',
    content: "import { createApp } from 'vue'\nimport App from './App.vue'\n\ncreateApp(App).mount('#app')\n",
  },
]

export type VueCheckStep =
  | { action: 'click' | 'submit' | 'expectVisible'; selector: string; value: '' }
  | { action: 'fill' | 'expectText' | 'expectValue'; selector: string; value: string }
  | { action: 'expectCount'; selector: string; value: string }

export const VUE_CHECK_ACTIONS = ['click', 'fill', 'submit', 'expectText', 'expectValue', 'expectCount', 'expectVisible'] as const
export interface VueCheck { name: string; steps: VueCheckStep[] }
const checkActions = new Set<string>(VUE_CHECK_ACTIONS)

export function validVueChecks(value: unknown): value is VueCheck[] {
  if (!Array.isArray(value) || !value.length || value.length > 6) return false
  return value.every((check) => {
    if (typeof check?.name !== 'string' || !check.name.trim() || check.name.length > 120
      || !Array.isArray(check.steps) || !check.steps.length || check.steps.length > 12) return false
    return check.steps.every((step) => typeof step?.selector === 'string' && !!step.selector.trim()
      && step.selector.length <= 160 && checkActions.has(step.action)
      && typeof step.value === 'string' && step.value.length <= 512
      && (step.action !== 'expectCount' || /^(0|[1-9]\d{0,3})$/.test(step.value)))
      && check.steps.some(({ action }) => action.startsWith('expect'))
  })
}

function authoredFiles(files: unknown): WorkspaceFile[] | null {
  if (!Array.isArray(files) || !files.length || files.length > 16) return null
  const paths = new Set<string>()
  for (const file of files) {
    if (typeof file?.path !== 'string' || !/^src\/(?:[\w-]+\/)*[\w.-]+\.(?:vue|[cm]?js|ts|css|json|svg)$/.test(file.path)
      || typeof file.content !== 'string' || file.content.length > 32_000) return null
    const key = file.path.toLowerCase()
    if (paths.has(key)) return null
    paths.add(key)
  }
  return files
}

/** Place the task's source in a complete Vite project. */
export function prepareVueExercise(exercise: Pick<Exercise, 'files' | 'solutionFiles' | 'fileName' | 'browserChecks'>) {
  const files = authoredFiles(exercise.files)
  const solutionFiles = authoredFiles(exercise.solutionFiles)
  if (!files || !solutionFiles || !validVueChecks(exercise.browserChecks)
    || !files.some(({ path, content }) => path === VUE_APP_FILE && content.trim())) return null
  const project = mergeFiles(vueScaffold, files)
  const names = new Map(project.map((file) => [file.path.toLowerCase(), file.path]))
  if (solutionFiles.some(({ path }) => names.has(path.toLowerCase()) && names.get(path.toLowerCase()) !== path)) return null
  return {
    files: project,
    solutionFiles,
    browserChecks: exercise.browserChecks,
    testFiles: [{ path: 'tests/browser-checks.json', content: JSON.stringify(exercise.browserChecks, null, 2) + '\n' }],
    fileName: files.some(({ path }) => path === exercise.fileName) ? exercise.fileName : VUE_APP_FILE,
  }
}
