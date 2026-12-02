import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const directory = await mkdtemp(join(tmpdir(), 'thinkling-project-smoke-'))
process.env.THINKLING_DATA = directory
const { buildProjectSnapshot, prepareProject, verifyRun } = await import('../../server/sandbox.ts')
const planId = Number(process.env.THINKLING_SMOKE_PLAN_ID) || Date.now()
const vue = { toolchain: 'npm', initializer: 'vite', version: 'latest',
  options: ['--template', 'vue', '--no-interactive'], buildScript: 'build', outputDirectory: 'dist' }
const react = { ...vue, options: ['--template', 'react', '--no-interactive'] }
const laravel = { toolchain: 'composer', initializer: 'laravel/laravel', version: 'latest',
  options: [], buildScript: '', outputDirectory: '' }

async function assertPreview(files, environment, title) {
  const result = await buildProjectSnapshot(files, environment)
  assert.ok('assets' in result, result.error)
  assert.ok(result.assets.some(({ path }) => path === 'index.html'))
  assert.ok(result.assets.some(({ content }) => content.includes(title)))
}

async function testFrontend(name, recipe, edit, title) {
  const project = await prepareProject(recipe, planId)
  assert.ok(project.files.some(({ path }) => path === edit.path))
  await assertPreview([edit], project.environment, title)
  assert.deepEqual(await prepareProject(recipe, planId), project)
  console.log(`${name}: official starter, offline build and environment reuse passed`)
}

async function testSavedPreview() {
  await assertPreview([
    { path: 'package.json', content: '{"type":"module"}' },
    { path: 'vite.config.mjs', content: "import vue from '@vitejs/plugin-vue'; export default { plugins: [vue()] }" },
    { path: 'index.html', content: '<div id="app"></div><script type="module" src="/src/main.js"></script>' },
    { path: 'src/main.js', content: "import { createApp } from 'vue'; import App from './App.vue'; createApp(App).mount('#app')" },
    { path: 'src/App.vue', content: '<template><h1>Existing project</h1></template>' },
  ], 'vue-preview', 'Existing project')
  console.log('Saved workspace: shared preview build passed')
}

async function testLaravel() {
  const project = await prepareProject(laravel, planId)
  assert.ok(project.files.some(({ path }) => path === 'bootstrap/app.php'))
  const lock = JSON.parse(project.files.find(({ path }) => path === 'composer.lock').content)
  const release = lock.packages.find(({ name }) => name === 'laravel/framework').version
  const test = {
    path: 'tests/check.php',
    content: `<?php
putenv('APP_ENV=testing');
putenv('APP_KEY=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
putenv('SESSION_DRIVER=array');
putenv('CACHE_STORE=array');
require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$kernel = $app->make(Illuminate\\Contracts\\Http\\Kernel::class);
$response = $kernel->handle(Illuminate\\Http\\Request::create('/hello'));
$passed = $response->getStatusCode() === 200 && $response->getContent() === 'Hello from Laravel';
echo $passed ? "PASS route returns the lesson title\\n" : "FAIL route returns the lesson title :: received HTTP ".$response->getStatusCode()."\\n";
exit($passed ? 0 : 1);
`,
  }
  const run = (message) => verifyRun({
    language: project.environment,
    testCommand: 'php tests/check.php',
    files: [test, {
      path: 'routes/web.php',
      content: `<?php\nIlluminate\\Support\\Facades\\Route::get('/hello', fn () => '${message}');\n`,
    }],
  })
  const starter = await run('TODO')
  assert.equal(starter.compileError, undefined, starter.compileError)
  assert.deepEqual(starter.results, [{ name: 'route returns the lesson title', ok: false, error: 'received HTTP 200' }])
  const solution = await run('Hello from Laravel')
  assert.equal(solution.exitCode, 0, solution.compileError)
  assert.ok(solution.results.some(({ ok }) => ok))
  assert.deepEqual(await prepareProject(laravel, planId), project)
  console.log(`Laravel ${release}: official starter, real HTTP-kernel check and environment reuse passed`)
}

try {
  const results = await Promise.allSettled([
    testFrontend('Vue', vue, { path: 'src/App.vue', content: '<template><h1>Vue project preview</h1></template>' }, 'Vue project preview'),
    testFrontend('React', react, { path: 'src/App.jsx', content: 'export default function App() { return <h1>React project preview</h1> }' }, 'React project preview'),
    testLaravel(),
    testSavedPreview(),
  ])
  const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
  if (failures.length) throw new AggregateError(failures, 'Project environment smoke checks failed')
} finally {
  await rm(directory, { recursive: true, force: true })
}
