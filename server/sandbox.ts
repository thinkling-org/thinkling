import { t } from './locale.ts'
// Run sandbox code in Docker containers.
// Each exercise has its own workspace mounted at /workspace and a dedicated container
// with no network access and limits on memory, CPU and process count.
import { initialDocker, findWorkingDocker } from './docker-connect.ts'
import tar from 'tar-stream'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { dataDirectory } from './data-directory.ts'
import { THINKLING_BACKEND_PY, THINKLING_PY } from './ml-helpers.ts'
import { readRunArtifacts } from './run-artifacts.ts'
import type { WebSocket } from 'ws'
import type { RunArtifacts, WorkspaceFile } from '../src/domain.ts'
import { ML_SANDBOX_ENVIRONMENT } from '../src/lib/plan-domains.ts'
import { readProjectAssets } from './project-assets.ts'
import type { ProjectBuild } from './project-assets.ts'
import { VUE_ENVIRONMENT, vueBuildDependencies, vueDependencies } from '../src/lib/vue-project.ts'
import { isProjectEnvironment, projectRecipe, type PreparedProject, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import { PROJECT_STARTER, projectDockerfile, readProjectStarter } from './project-runtime.ts'
import { mergeFiles } from '../src/lib/workspace-files.ts'

const DATA_DIR = path.resolve(dataDirectory())
const WS_ROOT = path.join(DATA_DIR, 'workspaces')
const PROJECT_ROOT = path.join(DATA_DIR, 'project-environments')
fs.mkdirSync(WS_ROOT, { recursive: true })

// The endpoint can change when Docker is installed or started. See reconnectDocker().
export let { docker, endpoint: dockerEndpoint } = initialDocker()

/** Probe known endpoints and reconnect to a running Docker daemon. */
export async function reconnectDocker() {
  const found = await findWorkingDocker()
  if (found) {
    docker = found.docker
    dockerEndpoint = found.endpoint
  }
  return found
}
// Stable Docker identifiers preserve existing images and containers after the rename.
const LABEL = 'codenoms'
const desktopNamespace = process.versions.electron
  ? createHash('sha256').update(WS_ROOT).digest('hex').slice(0, 12)
  : null
const containerLabel = desktopNamespace ? `codenoms.desktop.${desktopNamespace}` : LABEL
const IDLE_MS = 20 * 60_000

// Run sandbox code as an unprivileged user. On Linux, use the server user’s UID and GID
// so files created in the workspace have the correct owner on the host.
// Docker Desktop maps permissions on mounted directories on Windows and macOS.
const hostUid = process.platform === 'linux' ? process.getuid?.() : undefined
const SANDBOX_UID = hostUid || 1000
const SANDBOX_GID = hostUid ? process.getgid() : 1000
export const SANDBOX_USER = `${SANDBOX_UID}:${SANDBOX_GID}`
// Use a writable home directory in /tmp.
const SANDBOX_HOME = '/tmp'

// Add an /etc/passwd entry for the sandbox UID during the local build so tools such as
// .NET can create named mutexes. Keep existing entries such as node.
const COMMON = `ARG SANDBOX_UID=1000
ARG SANDBOX_GID=1000
RUN grep -q "^[^:]*:[^:]*:\${SANDBOX_GID}:" /etc/group || echo "codenoms:x:\${SANDBOX_GID}:" >> /etc/group; \\
    grep -q "^[^:]*:[^:]*:\${SANDBOX_UID}:" /etc/passwd || echo "codenoms:x:\${SANDBOX_UID}:\${SANDBOX_GID}::${SANDBOX_HOME}:/bin/bash" >> /etc/passwd
RUN mkdir -p /workspace
WORKDIR /workspace
ENV TERM=xterm-256color LANG=C.UTF-8 PS1='\\[\\e[1;35m\\]thinkling\\[\\e[0m\\]:\\[\\e[1;34m\\]\\w\\[\\e[0m\\]$ '
`

/** Runtime definitions by programming language. Each image builds locally on first use. */
interface SandboxEnvironment {
  label: string
  image: string
  dockerfile: string
  testExample: string
  /** Extra files in the build context, by path. */
  context?: Record<string, string>
  /** Container memory limit. Default 1024. */
  memoryMb?: number
  /** Command prefix for running a workspace script with captured artifacts. */
  scriptCommand?: string
  /** Exercise authoring guidance for tools and libraries installed in this image. */
  codeInstructions?: string
  project?: ProjectRecipe
}

type Progress = (message: string) => void

export const ENVS: Record<string, SandboxEnvironment> = {
  php: {
    label: 'PHP 8.3',
    image: 'codenoms/php:2',
    dockerfile: `FROM php:8.3-cli-alpine\nRUN apk add --no-cache bash\nCOPY --from=composer:2 /usr/bin/composer /usr/bin/composer\n${COMMON}`,
    testExample: 'php tests/run.php',
  },
  cpp: {
    label: 'C++20 (g++)',
    image: 'codenoms/cpp:2',
    dockerfile: `FROM alpine:3.20\nRUN apk add --no-cache bash g++ make cmake gdb\n${COMMON}`,
    testExample: 'g++ -std=c++20 -Wall -O0 -o /tmp/tests tests/tests.cpp && /tmp/tests',
  },
  python: {
    label: 'Python 3.12',
    image: 'codenoms/python:2',
    dockerfile: `FROM python:3.12-alpine\nRUN apk add --no-cache bash\nENV PYTHONDONTWRITEBYTECODE=1\n${COMMON}`,
    testExample: 'python tests/run.py',
  },
  javascript: {
    label: 'Node 22',
    image: 'codenoms/node:2',
    dockerfile: `FROM node:22-alpine\nRUN apk add --no-cache bash && npm i -g tsx typescript\n${COMMON}`,
    testExample: 'node tests/run.js',
  },
  typescript: {
    label: 'Node 22 + TypeScript',
    image: 'codenoms/node:2',
    dockerfile: `FROM node:22-alpine\nRUN apk add --no-cache bash && npm i -g tsx typescript\n${COMMON}`,
    testExample: 'tsx tests/run.ts',
  },
  go: {
    label: 'Go 1.23',
    image: 'codenoms/go:2',
    dockerfile: `FROM golang:1.23-alpine\nRUN apk add --no-cache bash\nENV GOCACHE=/tmp/gocache GOFLAGS=-mod=mod GOTOOLCHAIN=local\n${COMMON}`,
    testExample: 'go test -v ./...',
  },
  rust: {
    label: 'Rust',
    image: 'codenoms/rust:2',
    dockerfile: `FROM rust:1-alpine\nRUN apk add --no-cache bash musl-dev\n${COMMON}`,
    testExample: 'rustc --edition 2021 -o /tmp/tests tests/main.rs && /tmp/tests',
  },
  java: {
    label: 'Java 21',
    image: 'codenoms/java:2',
    dockerfile: `FROM eclipse-temurin:21-jdk-alpine\nRUN apk add --no-cache bash\n${COMMON}`,
    testExample: "javac -d /tmp/out $(find . -name '*.java') && java -cp /tmp/out TestRunner",
  },
  csharp: {
    label: '.NET 8',
    image: 'codenoms/dotnet:2',
    // Put bin/ and obj/ outside the workspace. On Docker Desktop for Windows, .NET builds
    // require mmap, which unprivileged users cannot use on some long mounted paths.
    dockerfile: `FROM mcr.microsoft.com/dotnet/sdk:8.0-alpine\nRUN apk add --no-cache bash\nENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 UseArtifactsOutput=true ArtifactsPath=/tmp/dotnet-artifacts\n${COMMON}`,
    testExample: 'dotnet run --project tests',
  },
  ruby: {
    label: 'Ruby 3.3',
    image: 'codenoms/ruby:2',
    dockerfile: `FROM ruby:3.3-alpine\nRUN apk add --no-cache bash\n${COMMON}`,
    testExample: 'ruby tests/run.rb',
  },
  sql: {
    label: 'SQLite',
    image: 'codenoms/sqlite:2',
    dockerfile: `FROM alpine:3.20\nRUN apk add --no-cache bash sqlite\n${COMMON}`,
    testExample: 'bash tests/run.sh',
  },
}
ENVS.c = ENVS.cpp

ENVS[VUE_ENVIRONMENT] = {
  label: 'Vue 3 + Vite',
  image: 'codenoms/vue-preview:2',
  dockerfile: `FROM node:22-alpine
RUN apk add --no-cache bash \\
 && npm install --prefix /opt/thinkling-vue --ignore-scripts --no-audit --no-fund --save-exact ${Object.entries({ ...vueDependencies, ...vueBuildDependencies }).map(([name, version]) => `${name}@${version}`).join(' ')} \\
 && ln -s /opt/thinkling-vue/node_modules /node_modules
ENV PATH=/node_modules/.bin:$PATH
${COMMON}`,
  testExample: 'npm run build',
}

// Machine learning: the scientific Python stack on Debian (wheels need glibc), about 1 GB.
// Built on the first ML lesson, while the build still has network access; containers have none.
// The thinkling helper and matplotlib backend feed the IDE's Charts, Training and Data tabs.
ENVS[ML_SANDBOX_ENVIRONMENT] = {
  label: 'Python 3.12 · scikit-learn 1.5',
  image: 'codenoms/python-ml:2',
  dockerfile: `FROM python:3.12-slim
RUN pip install --no-cache-dir numpy==2.1.3 pandas==2.2.3 scikit-learn==1.5.2 matplotlib==3.9.2
COPY thinkling/ /opt/thinkling/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/opt/thinkling MPLBACKEND=module://thinkling_backend MPLCONFIGDIR=/opt/thinkling/mpl OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2
RUN mkdir -p /opt/thinkling/mpl && python -c "import matplotlib.pyplot, sklearn, pandas" && chmod -R a+rwX /opt/thinkling/mpl
${COMMON}`,
  context: { 'thinkling/thinkling.py': THINKLING_PY, 'thinkling/thinkling_backend.py': THINKLING_BACKEND_PY },
  memoryMb: 2048,
  scriptCommand: 'python --',
  testExample: 'python tests/run.py',
  codeInstructions: `- Use numpy, pandas, scikit-learn, matplotlib or the standard library.
- For data exploration, preprocessing or training, use the attached CSV or include one in "files". Use up to 60 rows, load it with pandas.read_csv, name it in the prompt and omit unchanged data from "solutionFiles". Use random_state, keep training to seconds and put script execution under __main__.
- Choose outputs the learner will inspect: plt.show() for plots, thinkling.show(df.head(8), "name") for tables, thinkling.report(r2=...) for metrics, thinkling.log(epoch=e, loss=l, val_loss=v) or thinkling.log_model(model) for training. Never test these helpers.`,
}

export function envFor(lang: string) {
  const key = String(lang || '').toLowerCase()
  if (Object.hasOwn(ENVS, key)) return ENVS[key]
  if (!isProjectEnvironment(key)) return null
  try {
    const recipe = projectRecipe(JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, key, 'recipe.json'), 'utf8')))
    return recipe ? projectEnvironment(key, recipe) : null
  } catch {
    return null
  }
}

function projectEnvironment(key: string, recipe: ProjectRecipe): SandboxEnvironment {
  return {
    label: recipe.initializer,
    image: `thinkling/${key}:1`,
    dockerfile: projectDockerfile(recipe, COMMON, key),
    testExample: recipe.toolchain === 'composer' ? 'php tests/check.php' : `npm run ${recipe.buildScript}`,
    project: recipe,
  }
}

function dependencyMount(environment: string) {
  return { Type: 'volume' as const, Source: `thinkling-${environment}-vendor`, Target: '/workspace/vendor', ReadOnly: true }
}

const preparingProjects = new Map<string, Promise<PreparedProject>>()

export function prepareProject(raw: unknown, planId: unknown): Promise<PreparedProject> {
  const recipe = projectRecipe(raw)
  if (!recipe || typeof planId !== 'number' || !Number.isSafeInteger(planId) || planId < 1) {
    return Promise.reject(new Error(t('Invalid format')))
  }
  const digest = createHash('sha256').update(JSON.stringify({ planId, recipe, uid: SANDBOX_UID, gid: SANDBOX_GID, version: 1 })).digest('hex')
  const environment = `project-${digest.slice(0, 32)}`
  const pending = preparingProjects.get(environment)
  if (pending) return pending
  const dir = path.join(PROJECT_ROOT, environment)
  const preparing = (async () => {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'recipe.json'), JSON.stringify(recipe))
    const env = await ensureImage(environment)
    const starterFile = path.join(dir, 'starter.json')
    if (fs.existsSync(starterFile)) {
      return { environment, files: JSON.parse(fs.readFileSync(starterFile, 'utf8')) as WorkspaceFile[] }
    }
    const container = await docker.createContainer({
      Image: env.image,
      Cmd: ['true'],
      HostConfig: {
        NetworkMode: 'none',
        ...(recipe.toolchain === 'composer' && { Mounts: [dependencyMount(environment)] }),
      },
    })
    try {
      const files = await readProjectStarter(await container.getArchive({ path: PROJECT_STARTER }))
      const manifest = recipe.toolchain === 'npm' ? 'package.json' : 'composer.json'
      if (!files.some((file) => file.path === manifest)) throw new Error(t('Invalid format'))
      fs.writeFileSync(`${starterFile}.tmp`, JSON.stringify(files))
      fs.renameSync(`${starterFile}.tmp`, starterFile)
      return { environment, files }
    } finally {
      await container.remove().catch(() => {})
    }
  })().finally(() => preparingProjects.delete(environment))
  preparingProjects.set(environment, preparing)
  return preparing
}

// --------------------------------------------------------------- status / obrazy

export async function dockerStatus() {
  try {
    const v = await docker.version()
    return { available: true, version: v.Version, endpoint: dockerEndpoint?.label || null }
  } catch (err) {
    const found = await reconnectDocker()
    if (found && !found.permission) {
      const v = await docker.version().catch(() => null)
      if (v) return { available: true, version: v.Version, endpoint: dockerEndpoint?.label || null }
    }
    return {
      available: false,
      code: found?.permission ? 'EACCES' : err.code,
      error: found?.permission ? t('Docker access denied. Add your account to the docker group.') : err.code === 'ENOENT' ? t('Docker isn\'t running. Start Docker Desktop.') : err.message,
    }
  }
}

export async function imageExists(tag: string) {
  try {
    await docker.getImage(tag).inspect()
    return true
  } catch {
    return false
  }
}

const building = new Map<string, {
  promise: Promise<void>
  subscribe: (listener: Progress) => void
}>()

export function ensureImage(lang: string, onProgress?: Progress): Promise<SandboxEnvironment> {
  const env = envFor(lang)
  if (!env) return Promise.reject(new Error(t('No environment for language: {0}', [lang])))
  const existing = building.get(env.image)
  if (existing) {
    if (onProgress) existing.subscribe(onProgress)
    return existing.promise.then(() => env)
  }
  // An exercise can start listening while its image is already building in the background.
  const listeners = new Set<Progress>()
  let latest = ''
  function subscribe(listener: Progress) {
    listeners.add(listener)
    if (latest) listener(latest)
  }
  function report(message: string) {
    latest = message
    for (const listener of listeners) listener(message)
  }
  if (onProgress) subscribe(onProgress)
  const p = (async () => {
    if (await imageExists(env.image)) return
    report(t('Building {0} (one-time setup)…', [env.label]))
    const pack = tar.pack()
    pack.entry({ name: 'Dockerfile' }, env.dockerfile)
    for (const [name, content] of Object.entries(env.context || {})) pack.entry({ name }, content)
    pack.finalize()
    // tar-stream uses streamx, which provides the pipe interface Dockerode consumes.
    const stream = await docker.buildImage(pack as unknown as NodeJS.ReadableStream, {
      t: env.image,
      labels: { [LABEL]: '1' },
      buildargs: { SANDBOX_UID: String(SANDBOX_UID), SANDBOX_GID: String(SANDBOX_GID) },
    })
    await new Promise<void>((resolve, reject) => {
      docker.modem.followProgress(
        stream,
        (err, out) => {
          const failed = err || out?.find((o) => o.error)
          failed ? reject(new Error(err?.message || failed.error)) : resolve()
        },
        (ev) => {
          const line = (ev.stream || ev.status || '').trim()
          if (line) report(line.slice(0, 160))
        },
      )
    })
  })().finally(() => building.delete(env.image))
  building.set(env.image, { promise: p, subscribe })
  return p.then(() => env)
}

// --------------------------------------------------------------- workspace files

export function safeId(id: unknown) {
  const s = String(id || '')
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(s)) throw new Error(t('Invalid workspace ID'))
  return s
}

function wsDir(wsId) {
  return path.join(WS_ROOT, safeId(wsId))
}

function metaFile(wsId) {
  return path.join(WS_ROOT, `${safeId(wsId)}.json`)
}

export function readMeta(wsId) {
  try {
    return JSON.parse(fs.readFileSync(metaFile(wsId), 'utf8'))
  } catch {
    return null
  }
}

function resolveInWs(wsId, rel) {
  const base = wsDir(wsId)
  const p = path.resolve(base, String(rel || '').replace(/^[/\\]+/, ''))
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error(t('Path is outside the workspace'))
  return p
}

/** Write workspace files. Clear the directory first when reset is enabled. */
export function seedWorkspace(wsId: string, files: WorkspaceFile[], { lang, reset = false }: { lang?: string; reset?: boolean } = {}) {
  const dir = wsDir(wsId)
  const fresh = !fs.existsSync(dir)
  const validFiles = (files || []).filter((file) => file?.path)
  if (fresh || reset) {
    const starter = isProjectEnvironment(lang)
      ? JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, lang, 'starter.json'), 'utf8')) as WorkspaceFile[]
      : []
    if (reset) fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    for (const f of isProjectEnvironment(lang) ? mergeFiles(starter, validFiles) : validFiles) {
      const p = resolveInWs(wsId, f.path)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, f.content ?? '')
    }
  }
  if (lang) fs.writeFileSync(metaFile(wsId), JSON.stringify({ lang, updatedAt: Date.now() }))
  return fresh || reset
}

const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'target', '__pycache__', 'obj', 'bin', '.idea', '.vscode'])
/** Output left by manually running scripts in the terminal. */
const TERMINAL_ARTIFACTS_DIR = '.thinkling'

export function listFiles(wsId) {
  const base = wsDir(wsId)
  const out = []
  const walk = (dir, depth) => {
    if (depth > 8 || out.length > 800) return
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (dir === base && e.name === TERMINAL_ARTIFACTS_DIR) continue
      const full = path.join(dir, e.name)
      const rel = path.relative(base, full).split(path.sep).join('/')
      if (e.isDirectory()) {
        out.push({ path: rel, dir: true, skipped: SKIP_DIRS.has(e.name) })
        if (!SKIP_DIRS.has(e.name)) walk(full, depth + 1)
      } else if (e.isFile()) {
        const st = fs.statSync(full)
        out.push({ path: rel, dir: false, size: st.size, mtime: st.mtimeMs })
      }
    }
  }
  walk(base, 0)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

export function readFile(wsId, rel) {
  const p = resolveInWs(wsId, rel)
  const st = fs.statSync(p)
  if (st.size > 1_000_000) throw new Error(t('File is too large to edit (>1 MB)'))
  return { content: fs.readFileSync(p, 'utf8'), mtime: st.mtimeMs }
}

export function createFile(wsId, rel: unknown) {
  if (typeof rel !== 'string' || !rel.trim() || /^[/\\]/.test(rel) || /[\x00<>:"|?*]/.test(rel)) {
    throw new Error(t('Enter a valid relative file path'))
  }
  const normalized = rel.replaceAll('\\', '/')
  if (normalized.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(t('Enter a valid relative file path'))
  }
  const p = resolveInWs(wsId, normalized)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  try {
    fs.writeFileSync(p, '', { flag: 'wx' })
  } catch (err) {
    if (err.code === 'EEXIST') throw new Error(t('A file or folder already exists at this path'))
    throw err
  }
  return { mtime: fs.statSync(p).mtimeMs }
}

export function writeFile(wsId, rel, content) {
  const p = resolveInWs(wsId, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, content ?? '')
  return { mtime: fs.statSync(p).mtimeMs }
}

export function deletePath(wsId, rel) {
  const p = resolveInWs(wsId, rel)
  if (p === wsDir(wsId)) throw new Error(t('Cannot delete the workspace root'))
  fs.rmSync(p, { recursive: true, force: true })
}

// --------------------------------------------------------------- kontenery

const lastUsed = new Map()

function containerName(wsId) {
  const prefix = desktopNamespace ? `codenoms-desktop-${desktopNamespace}` : 'codenoms'
  return `${prefix}-${safeId(wsId)}`
}

export async function ensureContainer(wsId: string, lang: string, onProgress?: Progress) {
  const env = await ensureImage(lang, onProgress)
  const name = containerName(wsId)
  lastUsed.set(name, Date.now())
  const existing = docker.getContainer(name)
  try {
    const info = await existing.inspect()
    // Recreate containers from before the switch to unprivileged execution.
    if (info.Config.Image !== env.image || info.Config.Labels?.['codenoms.hardened'] !== '1') {
      await existing.remove({ force: true })
    } else {
      if (!info.State.Running) await existing.start()
      return existing
    }
  } catch {
    /* The container does not exist. */
  }
  fs.mkdirSync(wsDir(wsId), { recursive: true })
  const c = await docker.createContainer({
    name,
    Image: env.image,
    Cmd: ['sleep', 'infinity'],
    WorkingDir: '/workspace',
    Tty: false,
    Labels: { [containerLabel]: '1', 'codenoms.ws': wsId, 'codenoms.hardened': '1' },
    User: SANDBOX_USER,
    Env: ['TERM=xterm-256color', `HOME=${SANDBOX_HOME}`],
    HostConfig: {
      Mounts: [
        { Type: 'bind', Source: wsDir(wsId), Target: '/workspace' },
        ...(env.project?.toolchain === 'composer' ? [dependencyMount(lang)] : []),
      ],
      NetworkMode: 'none',
      Memory: (env.memoryMb || 1024) * 1024 * 1024,
      MemorySwap: (env.memoryMb || 1024) * 1024 * 1024,
      NanoCpus: 2_000_000_000,
      PidsLimit: 512,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      AutoRemove: true,
    },
  })
  await c.start()
  return c
}

/** Run a command without a TTY, with a timeout. */
export async function execIn(wsId: string, lang: string, cmd: string, {
  timeoutSec = 60, onProgress, artifacts = false,
}: { timeoutSec?: number; onProgress?: Progress; artifacts?: boolean } = {}): Promise<{
  exitCode: number; output: string; timedOut: boolean; artifacts?: RunArtifacts
}> {
  const c = await ensureContainer(wsId, lang, onProgress)
  if (!artifacts || !envFor(lang)?.scriptCommand) return execute(c, cmd, timeoutSec)

  const directory = `thinkling-run-${randomUUID()}`
  const outputPath = `/tmp/${directory}`
  try {
    const result = await execute(c, cmd, timeoutSec, [`THINKLING_OUT=${outputPath}`])
    const archive = await c.getArchive({ path: outputPath }).catch(() => null)
    const collected = archive ? await readRunArtifacts(archive, directory) : { figures: [], tables: [], metrics: {}, training: [] }
    return { ...result, artifacts: collected }
  } finally {
    await execute(c, `rm -rf -- ${outputPath}`, 5).catch(() => {})
  }
}

export async function buildProjectWorkspace(wsId: string): Promise<ProjectBuild> {
  const environment = readMeta(wsId)?.lang
  const recipe = envFor(environment)?.project
  if (environment !== VUE_ENVIRONMENT && recipe?.toolchain !== 'npm') throw new Error(t('Workspace does not exist'))
  const status = await dockerStatus()
  if (!status.available) return { error: status.error, unavailable: true }
  const directory = `thinkling-preview-${randomUUID()}`
  const target = `/tmp/${directory}`
  let container: Awaited<ReturnType<typeof ensureContainer>> | undefined
  try {
    container = await ensureContainer(wsId, environment)
    const command = recipe
      ? `mkdir -p ${target} && cp -a /workspace/. ${target}/ && cd ${target} && npm run ${recipe.buildScript}`
      : `vite build --configLoader runner --outDir ${target}`
    const result = await execute(container, command, 45)
    if (result.exitCode !== 0) {
      return { error: result.output.trim().slice(-5000) || t('exit code {0}', [result.exitCode]) }
    }
    const output = recipe ? `${target}/${recipe.outputDirectory}` : target
    const assets = await readProjectAssets(await container.getArchive({ path: output }), path.posix.basename(output))
    return assets.some((file) => file.path === 'index.html')
      ? { assets }
      : { error: 'The build did not produce index.html.' }
  } catch (error) {
    return { error: String(error.message || error), unavailable: !container }
  } finally {
    if (container) await execute(container, `rm -rf -- ${target}`, 5).catch(() => {})
  }
}

async function inTemporaryProject<T>(environment: string, files: WorkspaceFile[], run: (wsId: string) => Promise<T>): Promise<T> {
  const wsId = `project-check-${randomUUID()}`
  const dir = wsDir(wsId)
  try {
    seedWorkspace(wsId, files, { lang: environment })
    return await run(wsId)
  } finally {
    await stopWorkspace(wsId)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(metaFile(wsId), { force: true })
  }
}

export function buildProjectSnapshot(files: WorkspaceFile[], environment = VUE_ENVIRONMENT): Promise<ProjectBuild> {
  return inTemporaryProject(environment, files, buildProjectWorkspace)
}

async function execute(c: Awaited<ReturnType<typeof ensureContainer>>, cmd: string, timeoutSec: number, env?: string[]) {
  const exec = await c.exec({
    Cmd: ['timeout', '-s', 'KILL', String(timeoutSec), 'bash', '-c', cmd],
    AttachStdout: true,
    AttachStderr: true,
    WorkingDir: '/workspace',
    Tty: false,
    ...(env && { Env: env }),
  })
  const stream = await exec.start({ hijack: true, stdin: false })
  let output = ''
  const cap = (chunk) => {
    if (output.length < 200_000) output += chunk.toString('utf8')
  }
  const out = new PassThrough()
  const err = new PassThrough()
  out.on('data', cap)
  err.on('data', cap)
  docker.modem.demuxStream(stream, out, err)
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, (timeoutSec + 5) * 1000)
    stream.on('end', () => (clearTimeout(t), resolve()))
    stream.on('close', () => (clearTimeout(t), resolve()))
  })
  const info = await exec.inspect()
  const exitCode = info.ExitCode ?? -1
  return { exitCode, output, timedOut: exitCode === 137 }
}

/** Connect an interactive shell to a WebSocket. */
export async function attachShell(wsId: string, ws: WebSocket) {
  const meta = readMeta(wsId)
  if (!meta?.lang) throw new Error(t('Workspace does not exist'))
  const c = await ensureContainer(wsId, meta.lang)
  const exec = await c.exec({
    Cmd: ['bash', '-i'],
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: true,
    WorkingDir: '/workspace',
    Env: ['TERM=xterm-256color'],
  })
  const stream = await exec.start({ hijack: true, stdin: true, Tty: true })
  const dec = new StringDecoder('utf8')
  stream.on('data', (d) => {
    lastUsed.set(containerName(wsId), Date.now())
    if (ws.readyState === 1) ws.send(dec.write(d))
  })
  stream.on('end', () => ws.readyState === 1 && ws.close())
  ws.on('message', (raw) => {
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }
    if (msg.t === 'i' && typeof msg.d === 'string') stream.write(msg.d)
    else if (msg.t === 'r' && msg.c > 0 && msg.r > 0) exec.resize({ h: msg.r, w: msg.c }).catch(() => {})
  })
  ws.on('close', () => {
    try {
      stream.write('exit\n')
      stream.end()
    } catch {}
  })
}

export async function stopWorkspace(wsId) {
  try {
    await docker.getContainer(containerName(wsId)).remove({ force: true })
  } catch {}
}

/** Remove sandbox containers owned by this instance. */
export async function cleanupAll() {
  try {
    const list = await docker.listContainers({ all: true, filters: { label: [`${containerLabel}=1`] } })
    await Promise.all(list.map((c) => docker.getContainer(c.Id).remove({ force: true }).catch(() => {})))
  } catch {}
}

// zatrzymuj bezczynne kontenery
setInterval(async () => {
  const now = Date.now()
  for (const [name, t] of lastUsed) {
    if (now - t > IDLE_MS) {
      lastUsed.delete(name)
      docker.getContainer(name).remove({ force: true }).catch(() => {})
    }
  }
}, 60_000).unref()

// --------------------------------------------------------------- tests

/**
 * Test protocol: each line contains "PASS <name>" or "FAIL <name> :: <description>".
 * Also accept output from `go test -v` ("--- PASS: TestX").
 */
export function parseTestOutput(output, exitCode) {
  const results = []
  for (const raw of String(output).split(/\r?\n/)) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '').trim()
    let m = line.match(/^(PASS|FAIL)\s+(.+?)(?:\s+::\s+(.*))?$/)
    if (m) {
      results.push({ name: m[2], ok: m[1] === 'PASS', error: m[3] || (m[1] === 'FAIL' ? t('test failed') : undefined) })
      continue
    }
    m = line.match(/^---\s+(PASS|FAIL):\s+(\S+)/)
    if (m) results.push({ name: m[2], ok: m[1] === 'PASS', error: m[1] === 'FAIL' ? t('test failed') : undefined })
  }
  const tail = String(output).split(/\r?\n/).slice(-40).join('\n').trim()
  const compileError = !results.length && exitCode !== 0 ? tail || t('exit code {0}', [exitCode]) : undefined
  if (results.length && exitCode !== 0 && results.every((r) => r.ok)) {
    results.push({ name: t('(process)'), ok: false, error: t('exited with code {0}', [exitCode]) })
  }
  return { results, compileError, logs: [{ level: 'log', text: output }], exitCode }
}

/** Run tests once against a supplied set of files. */
export async function verifyRun({ language, files, testCommand, onProgress }) {
  const lang = String(language).toLowerCase()
  if (envFor(lang)?.project?.toolchain === 'composer') {
    return inTemporaryProject(lang, files, async (wsId) => {
      const run = await execIn(wsId, lang, testCommand, { timeoutSec: 90, onProgress })
      return { ...parseTestOutput(run.output, run.exitCode), timedOut: run.timedOut }
    })
  }
  const verifyWs = `verify-${lang}`
  const sub = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  seedWorkspace(verifyWs, [], { lang })
  const subDir = resolveInWs(verifyWs, sub)
  fs.mkdirSync(subDir, { recursive: true })
  for (const f of files || []) {
    const p = path.resolve(subDir, f.path.replace(/^[/\\]+/, ''))
    if (!p.startsWith(subDir + path.sep)) continue
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, f.content ?? '')
  }
  try {
    // Use a separate .NET artifact directory per run because the verification container is shared.
    const r = await execIn(verifyWs, lang, `cd /workspace/${sub} && export ArtifactsPath=/tmp/dotnet-artifacts/${sub} && ${testCommand}`, { timeoutSec: 90, onProgress })
    return { ...parseTestOutput(r.output, r.exitCode), timedOut: r.timedOut }
  } finally {
    fs.rmSync(subDir, { recursive: true, force: true })
  }
}
