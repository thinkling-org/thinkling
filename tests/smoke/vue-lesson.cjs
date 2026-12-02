// Run with Electron after building, optionally passing a packaged app.asar.
const { app, BrowserWindow, dialog, webContents } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: delay } = require('node:timers/promises')

const root = path.resolve(__dirname, '../..')
const appPath = process.argv[2] ? path.resolve(process.argv[2]) : root
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thinkling-vue-lesson-'))
const data = path.join(dataRoot, 'data')
const shim = path.join(dataRoot, 'claude.cmd')
const cli = path.join(dataRoot, 'node_modules/@anthropic-ai/claude-code/cli.js')
const responses = path.join(dataRoot, 'responses.json')
const calls = path.join(dataRoot, 'calls.jsonl')
const state = path.join(data, 'db.json')
const reopenLegacyDraft = process.env.THINKLING_SMOKE_LEGACY === '1'
fs.mkdirSync(data)
fs.mkdirSync(path.dirname(cli), { recursive: true })
fs.writeFileSync(shim, '')
fs.writeFileSync(calls, '')
fs.copyFileSync(path.join(root, 'tests/e2e/support/fake-cli.cjs'), cli)
fs.writeFileSync(state, JSON.stringify({
  settings: { setupDone: true, locale: 'en', sound: false, claudeBin: shim },
}))
Object.assign(process.env, { THINKLING_DATA: data, CLAUDE_BIN: shim, E2E_RESPONSES: responses, E2E_CALLS: calls })
app.setPath('userData', dataRoot)
app.getAppPath = () => appPath
app.getVersion = () => require(path.join(appPath, 'package.json')).version
dialog.showErrorBox = (title, message) => { console.error(title, message); app.exit(1) }

const label = '<script setup>defineProps({ total: Number })</script>\n<template><output data-total>{{ total }}</output></template>\n'
const starter = `<script setup>
import { ref } from 'vue'
import TotalLabel from './components/TotalLabel.vue'
const total = ref(0)
function increment() {
  // TODO
}
</script>
<template>
  <TotalLabel :total="total" />
  <button data-add @click="increment">Add one</button>
</template>
`
const solution = starter.replace('// TODO', 'total.value++')
const browserChecks = [{
  name: 'The label starts at zero',
  steps: [{ action: 'expectText', selector: '[data-total]', value: '0' }],
}, {
  name: 'Clicking updates the child prop',
  steps: [
    { action: 'click', selector: '[data-add]', value: '' },
    { action: 'expectText', selector: '[data-total]', value: '1' },
  ],
}]
const exercise = {
  type: 'code', stage: 'practice', title: 'Wire the child label', prompt: 'Update the child label after a click.',
  codeLanguage: 'vue', fileName: 'src/App.vue', requirements: ['Increase total by one.'],
  hints: ['Use total.value.'], explanation: 'A ref triggers a render when its value changes.',
  syntax: [{ title: 'Update a ref', code: 'position.value++', explanation: 'Change the stored number.' }],
  files: [{ path: 'src/App.vue', content: starter }, { path: 'src/components/TotalLabel.vue', content: label }],
  solutionFiles: [{ path: 'src/App.vue', content: solution }], browserChecks,
}
const practice = { hints: ['Watch the ref.'], explanation: 'A ref updates its consumers.' }
fs.writeFileSync(responses, JSON.stringify({
  understand: { data: {
    level: 'Junior', goal: 'Build Vue components', domain: 'programming', technologies: [{ name: 'Vue', status: 'basics' }],
    topics: [], formats: [], askDeadline: false, missing: '', ready: true,
  } },
  plan: { data: {
    title: 'Vue in Practice', summary: 'Build working Vue components.', goal: 'Build real Vue apps.',
    level: 'Junior', levelSummary: 'Practice reactive state.', language: 'javascript', framework: 'vue', domain: 'programming',
    project: { toolchain: 'npm', initializer: 'vite', version: 'latest',
      options: ['--template', 'vue', '--no-interactive'], buildScript: 'build', outputDirectory: 'dist' },
    durationWeeks: 1, weakSpots: [], modules: [{
      title: 'Vue components', week: 1, description: 'Build and connect components.',
      lessons: [{ title: 'Reactive labels', kind: 'code', focus: 'Update the UI after user input.', activity: 'standard', blocks: [] }],
    }],
  } },
  lesson: { data: {
    intro: { outcomes: ['Update Vue state'], relevance: 'Connect a button and a component', focus: 'Watch who owns the state' },
    exercises: [
      { type: 'learn', stage: 'learn', title: 'A reactive value', prompt: 'Vue renders refs.', code: 'const total = ref(0)', codeLanguage: 'javascript', explanation: 'Change total.value to trigger a render.' },
      exercise,
      { ...exercise, title: 'Repeat with a label' },
      { type: 'choice', stage: 'practice', prompt: 'Which value changes?', options: ['total.value', 'the file name'], correctIndex: 0, ...practice },
      { type: 'open', stage: 'practice', prompt: 'Why does the child update?', referenceAnswer: 'Its prop changed.', ...practice },
      { ...exercise, title: 'Connect a real component', stage: 'check' },
      { type: 'open', stage: 'check', prompt: 'What made the UI reactive?', referenceAnswer: 'The parent changed a ref.' },
    ],
    flashcards: [],
  } },
}))

const legacyLessonId = 'legacy-vue-lesson'
const legacyWorkspaceId = 'legacy-vue-exercise'
const savedDraft = solution.replace('Add one', 'Edit from the saved draft')

function seedLegacyDraft() {
  const existing = JSON.parse(fs.readFileSync(state, 'utf8'))
  fs.writeFileSync(state, JSON.stringify({
    ...existing,
    profile: { description: 'Learn Vue components', minutesPerDay: 20, style: 'code' },
    plan: {
      title: 'Vue in Practice', summary: 'Build Vue components.', goal: 'Build real Vue apps.',
      level: 'Junior', levelSummary: '', language: 'javascript', framework: 'vue', createdAt: 123,
      durationWeeks: 1, weakSpots: [], modules: [{
        id: 'm0', title: 'Vue components', week: 1, description: 'Build and connect components.',
        lessons: [{ id: legacyLessonId, title: 'Saved reactive labels', kind: 'code', focus: 'Render state.', status: 'current' }],
      }],
    },
    lessons: { [legacyLessonId]: {
      intro: { outcomes: ['Update Vue state'], relevance: 'Connect a button and a component', focus: 'Watch who owns the state' },
      exercises: [
        { id: 'legacy-example', type: 'learn', stage: 'learn', title: 'A reactive value', prompt: 'Vue renders refs.' },
        { ...exercise, id: legacyWorkspaceId, runtime: 'vue', testsStatus: 'verified' },
      ],
      flashcards: [], runtime: 'vue', format: 4, generatedAt: 1,
    } },
  }))

  const workspaces = path.join(data, 'workspaces')
  const workspace = path.join(workspaces, legacyWorkspaceId)
  const files = {
    'package.json': '{"type":"module"}',
    'vite.config.mjs': "import vue from '@vitejs/plugin-vue'; export default { plugins: [vue()] }",
    'index.html': '<div id="app"></div><script type="module" src="/src/main.js"></script>',
    'src/main.js': "import { createApp } from 'vue'; import App from './App.vue'; createApp(App).mount('#app')",
    'src/App.vue': savedDraft,
    'src/components/TotalLabel.vue': label,
  }
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(workspace, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  fs.writeFileSync(path.join(workspaces, `${legacyWorkspaceId}.json`), JSON.stringify({ lang: 'vue-preview', updatedAt: 1 }))
}

if (reopenLegacyDraft) seedLegacyDraft()

async function waitFor(get, description, timeout = 12_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const result = await get()
    if (result) return result
    await delay(50)
  }
  throw new Error(`Timed out: ${description}`)
}

app.whenReady().then(async () => {
  const win = await waitFor(() => BrowserWindow.getAllWindows()[0], 'main window')
  const page = win.webContents
  const ui = (code) => page.executeJavaScript(code).catch((cause) => { throw new Error(`Renderer execution failed: ${code}`, { cause }) })
  const readyButton = (text) => ui(`[...document.querySelectorAll('button')].some((button) => !button.disabled && button.textContent.trim() === ${JSON.stringify(text)})`)
  async function clickText(text, timeout) {
    await waitFor(() => readyButton(text), text, timeout)
    await ui(`[...document.querySelectorAll('button')].find((button) => !button.disabled && button.textContent.trim() === ${JSON.stringify(text)}).click()`)
  }
  const exists = (selector) => ui(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)
  const click = (selector) => ui(`document.querySelector(${JSON.stringify(selector)}).click()`)
  const saved = () => JSON.parse(fs.readFileSync(state, 'utf8'))

  if (reopenLegacyDraft) {
    await waitFor(() => exists('button[aria-label*="Saved reactive labels"]'), 'saved legacy lesson')
    await click('button[aria-label*="Saved reactive labels"]')
    await clickText('Start +20 XP')
    await clickText('Start learning', 180_000)
    await clickText('Open editor')
    const address = await waitFor(() => ui('document.querySelector(".project-preview .address")?.textContent?.startsWith("http://") && document.querySelector(".project-preview .address").textContent'), 'preview address')
    const preview = await waitFor(() => webContents.getAllWebContents().find((contents) => contents.getURL() === address), 'legacy project preview', 60_000)
    await waitFor(() => preview.executeJavaScript('document.querySelector("[data-add]")?.textContent === "Edit from the saved draft"'), 'edited draft displayed', 60_000)
    await clickText('Check in Chromium')
    await waitFor(() => ui('document.body.textContent.includes("This part works")'), 'legacy draft passes checks', 60_000)
    const migrated = await ui('fetch("/api/state").then(response => response.json())')
    assert.equal(migrated.lessons[legacyLessonId].runtime, 'project')
    assert.equal(migrated.lessons[legacyLessonId].exercises[1].id, legacyWorkspaceId)
    assert.equal(fs.readFileSync(path.join(data, 'workspaces', legacyWorkspaceId, 'src/App.vue'), 'utf8'), savedDraft)
    assert.equal(fs.readFileSync(calls, 'utf8'), '')
    console.log('Migrated Vue lesson reopened its saved draft')
    app.quit()
    return
  }

  await waitFor(() => exists('textarea'), 'study plan form')
  await ui(`(() => {
    const field = document.querySelector('textarea')
    field.value = 'I know basic JavaScript and want to learn Vue.js through runnable component exercises.'
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await clickText('Continue')
  await clickText('Generate plan')
  await clickText('Get started')
  await waitFor(() => exists('button[aria-label*="Reactive labels"]'), 'generated Vue lesson')
  await click('button[aria-label*="Reactive labels"]')
  await clickText('Start +20 XP')
  await clickText('Start learning', 180_000)
  await clickText('Open editor')
  await waitFor(() => exists('.tree button[title="package.json"]'), 'project tree')
  await waitFor(() => exists('.tree button[title="src/App.vue"]'), 'active source folder')
  await click('.tree button[title="src/components"]')
  await click('.tree button[title="tests"]')
  for (const file of ['package.json', 'vite.config.js', 'index.html', 'src/main.js', 'src/App.vue', 'src/components/TotalLabel.vue', 'tests/browser-checks.json']) {
    assert.equal(await exists(`.tree button[title="${file}"]`), true, file)
  }
  const lesson = Object.values(saved().lessons)[0]
  assert.equal(lesson.runtime, 'project')
  assert.equal(lesson.exercises.find((card) => card.type === 'code').testsStatus, 'verified')
  const workspace = path.join(data, 'workspaces', lesson.exercises.find((card) => card.type === 'code').id)
  const appFile = path.join(workspace, 'src/App.vue')
  const address = await waitFor(() => ui('document.querySelector(".project-preview .address")?.textContent?.startsWith("http://") && document.querySelector(".project-preview .address").textContent'), 'preview address')
  const preview = await waitFor(() => webContents.getAllWebContents().find((contents) => contents.getURL() === address), 'Vite preview', 60_000)
  const entryScript = () => preview.executeJavaScript('document.querySelector(\'script[type="module"]\')?.src')
  const initialScript = await entryScript()
  assert.ok(initialScript)
  assert.equal(await preview.executeJavaScript('document.querySelector("[data-total]").textContent'), '0')
  assert.equal(await preview.executeJavaScript('typeof require + ":" + typeof window.thinklingProjectPreview'), 'undefined:undefined')
  assert.equal((await fetch(address)).status, 403)

  await click('button[title="src/components/TotalLabel.vue"]')
  await waitFor(() => exists('.tree [title="src/components/TotalLabel.vue"][aria-current="true"]'), 'nested file opens')
  await click('button[title="src/App.vue"]')
  await waitFor(() => exists('.tree [title="src/App.vue"][aria-current="true"]'), 'main file reopens')
  win.focus()
  page.focus()
  await ui('document.querySelector(".monaco-editor textarea").focus()')
  const modifiers = process.platform === 'darwin' ? ['meta'] : ['control']
  page.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers })
  page.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers })
  await ui(`(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', ${JSON.stringify(solution)})
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })()`)
  await waitFor(() => fs.readFileSync(appFile, 'utf8') === solution, 'editor saves the changed component')
  await clickText('Build preview', 60_000)
  await waitFor(async () => {
    const buildError = await ui('document.querySelector(".project-preview .build-error pre")?.textContent')
    if (buildError) throw new Error(`Preview build failed: ${buildError}`)
    const script = await entryScript()
    return script && script !== initialScript && await readyButton('DevTools')
  }, 'updated Vite bundle in Chromium', 60_000)
  await preview.executeJavaScript('document.querySelector("[data-add]").click()')
  await waitFor(() => preview.executeJavaScript('document.querySelector("[data-total]")?.textContent === "1"'), 'live Vue update')
  await clickText('Check in Chromium')
  await waitFor(() => ui('document.body.textContent.includes("This part works")'), 'real Chromium grade', 60_000)
  assert.equal(fs.readFileSync(appFile, 'utf8'), solution)
  assert.equal(fs.readFileSync(path.join(workspace, 'src/components/TotalLabel.vue'), 'utf8'), label)
  page.reload()
  await clickText('Start learning', 30_000)
  await clickText('Open editor')
  await waitFor(() => exists('.tree [title="src/App.vue"][aria-current="true"]'), 'reopened project files')
  await clickText('Check in Chromium')
  await waitFor(() => ui('document.body.textContent.includes("This part works")'), 'reopened draft passes', 60_000)
  const tasks = fs.readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line).task)
  assert.deepEqual(tasks, ['understand', 'plan', 'lesson'])
  console.log('Generated Vue lesson smoke passed')
  app.quit()
}).catch((error) => { console.error(error); app.exit(1) })

import(pathToFileURL(path.join(appPath, 'dist-node/electron/main.js')).href).catch((error) => {
  console.error(error)
  app.exit(1)
})
