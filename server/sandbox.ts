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
import type { Container } from 'dockerode'
import type { RawData, WebSocket } from 'ws'
import type { RunArtifacts, WorkspaceFile } from '../src/domain.ts'
import { ML_SANDBOX_ENVIRONMENT } from '../src/lib/plan-domains.ts'
import { readProjectAssets } from './project-assets.ts'
import type { ProjectBuild } from './project-assets.ts'
import { isProjectEnvironment, projectRecipe, type PreparedProject, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import { PROJECT_STARTER, projectImage, readProjectStarter, type PreviewBuild } from './project-runtime.ts'
import { legacyProjectEnvironments } from './project-compat.ts'
import { mergeFiles } from '../src/lib/workspace-files.ts'
import {
  initializeWorkspace, listFiles, readWorkspaceMetadata, removeWorkspaceFiles, resolveWorkspacePath, safeId,
  workspaceDirectory, WORKSPACE_ROOT,
} from './workspace-files.ts'

const DATA_DIR = path.resolve(dataDirectory())
const PROJECT_ROOT = path.join(DATA_DIR, 'project-environments')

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
  ? createHash('sha256').update(WORKSPACE_ROOT).digest('hex').slice(0, 12)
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
  preview?: PreviewBuild
  starterManifest?: string
  /** Shared dependencies mounted read-only into a project workspace. */
  dependencyDirectory?: string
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

const savedProjectEnvironments = legacyProjectEnvironments(COMMON)

export function envFor(lang: string): SandboxEnvironment | null {
  const key = String(lang || '').toLowerCase()
  if (Object.hasOwn(ENVS, key)) return ENVS[key]
  if (Object.hasOwn(savedProjectEnvironments, key)) return savedProjectEnvironments[key]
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
    ...projectImage(recipe, COMMON, key),
    project: recipe,
  }
}

function dependencyMounts(environment: string, directory?: string) {
  return directory ? [{
    Type: 'volume' as const, Source: `thinkling-${environment}-${directory}`, Target: `/workspace/${directory}`, ReadOnly: true,
  }] : []
}

function readProjectFiles(environment: string): WorkspaceFile[] {
  return JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, environment, 'starter.json'), 'utf8'))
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
      return { environment, files: readProjectFiles(environment) }
    }
    const container = await docker.createContainer({
      Image: env.image,
      Cmd: ['true'],
      HostConfig: {
        NetworkMode: 'none',
        Mounts: dependencyMounts(environment, env.dependencyDirectory),
      },
    })
    try {
      const files = await readProjectStarter(await container.getArchive({ path: PROJECT_STARTER }))
      if (!files.some((file) => file.path === env.starterManifest)) throw new Error(t('Invalid format'))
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

export function seedWorkspace(wsId: string, files: WorkspaceFile[], { lang, reset = false }: { lang?: string; reset?: boolean } = {}) {
  return initializeWorkspace(wsId, () => {
    const authoredFiles = (files || []).filter((file) => file?.path)
    return isProjectEnvironment(lang) ? mergeFiles(readProjectFiles(lang), authoredFiles) : authoredFiles
  }, { lang, reset })
}

export async function openWorkspace({ wsId, language, files, reset = false }: {
  wsId: string
  language: string
  files: WorkspaceFile[]
  reset?: boolean
}, onProgress?: Progress) {
  safeId(wsId)
  const environment = await ensureImage(language, onProgress)
  if (reset) {
    await stopWorkspace(wsId)
    // Keep the draft until its replacement container is running.
    await startWorkspaceContainer(wsId, language, environment)
  }
  const seeded = seedWorkspace(wsId, files, { lang: language, reset })
  if (!reset) await startWorkspaceContainer(wsId, language, environment)
  return { seeded, env: environment.label, scriptCommand: environment.scriptCommand, files: listFiles(wsId) }
}

// --------------------------------------------------------------- kontenery

const lastUsed = new Map()
const startingContainers = new Map<string, { image: string; container: Promise<Container> }>()

function containerName(wsId) {
  const prefix = desktopNamespace ? `codenoms-desktop-${desktopNamespace}` : 'codenoms'
  return `${prefix}-${safeId(wsId)}`
}

export async function ensureContainer(wsId: string, lang: string, onProgress?: Progress) {
  const environment = await ensureImage(lang, onProgress)
  return startWorkspaceContainer(wsId, lang, environment)
}

async function startWorkspaceContainer(wsId: string, language: string, environment: SandboxEnvironment): Promise<Container> {
  const name = containerName(wsId)
  lastUsed.set(name, Date.now())
  const starting = startingContainers.get(name)
  if (starting) {
    if (starting.image === environment.image) return starting.container
    await starting.container.catch(() => {})
    return startWorkspaceContainer(wsId, language, environment)
  }

  const container = openContainer(name, wsId, language, environment).finally(() => startingContainers.delete(name))
  startingContainers.set(name, { image: environment.image, container })
  return container
}

async function openContainer(name: string, wsId: string, language: string, environment: SandboxEnvironment) {
  const existing = docker.getContainer(name)
  try {
    const info = await existing.inspect()
    // Recreate containers from before the switch to unprivileged execution.
    if (info.Config.Image !== environment.image || info.Config.Labels?.['codenoms.hardened'] !== '1') {
      await existing.remove({ force: true })
    } else {
      if (!info.State.Running) await existing.start()
      return existing
    }
  } catch {
    /* The container does not exist. */
  }
  fs.mkdirSync(workspaceDirectory(wsId), { recursive: true })
  const memory = (environment.memoryMb || 1024) * 1024 * 1024
  const container = await docker.createContainer({
    name,
    Image: environment.image,
    Cmd: ['sleep', 'infinity'],
    WorkingDir: '/workspace',
    Tty: false,
    Labels: { [containerLabel]: '1', 'codenoms.ws': wsId, 'codenoms.hardened': '1' },
    User: SANDBOX_USER,
    Env: ['TERM=xterm-256color', `HOME=${SANDBOX_HOME}`],
    HostConfig: {
      Mounts: [
        { Type: 'bind', Source: workspaceDirectory(wsId), Target: '/workspace' },
        ...dependencyMounts(language, environment.dependencyDirectory),
      ],
      NetworkMode: 'none',
      Memory: memory,
      MemorySwap: memory,
      NanoCpus: 2_000_000_000,
      PidsLimit: 512,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges:true'],
      AutoRemove: true,
    },
  })
  await container.start()
  return container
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
  const environment = readWorkspaceMetadata(wsId)?.lang
  const preview = envFor(environment)?.preview
  if (!preview) throw new Error(t('Workspace does not exist'))
  const status = await dockerStatus()
  if (!status.available) return { error: status.error, unavailable: true }
  const directory = `thinkling-preview-${randomUUID()}`
  const target = `/tmp/${directory}`
  let container: Awaited<ReturnType<typeof ensureContainer>> | undefined
  try {
    container = await ensureContainer(wsId, environment)
    const command = `mkdir -p ${target} && cp -a /workspace/. ${target}/ && cd ${target} && ${preview.command}`
    const result = await execute(container, command, 45)
    if (result.exitCode !== 0) {
      return { error: result.output.trim().slice(-5000) || t('exit code {0}', [result.exitCode]) }
    }
    const output = `${target}/${preview.outputDirectory}`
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
  try {
    seedWorkspace(wsId, files, { lang: environment })
    return await run(wsId)
  } finally {
    await stopWorkspace(wsId)
    removeWorkspaceFiles(wsId)
  }
}

export function buildProjectSnapshot(files: WorkspaceFile[], environment: string): Promise<ProjectBuild> {
  if (!envFor(environment)?.preview) return Promise.reject(new Error(t('Workspace does not exist')))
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
  const meta = readWorkspaceMetadata(wsId)
  if (!meta?.lang) throw new Error(t('Workspace does not exist'))

  // The WebSocket may receive input while Docker is still opening the shell.
  const pendingMessages: RawData[] = []
  let forwardMessage: ((message: RawData) => void) | undefined
  ws.on('message', (message) => {
    if (forwardMessage) forwardMessage(message)
    else if (pendingMessages.length < 100) pendingMessages.push(message)
  })

  const c = await ensureContainer(wsId, meta.lang)
  if (ws.readyState !== 1) return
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
  function closeShell() {
    try {
      stream.write('exit\n')
      stream.end()
    } catch {}
  }
  if (ws.readyState !== 1) {
    closeShell()
    return
  }

  const dec = new StringDecoder('utf8')
  stream.on('data', (d) => {
    lastUsed.set(containerName(wsId), Date.now())
    if (ws.readyState === 1) ws.send(dec.write(d))
  })
  stream.on('end', () => ws.readyState === 1 && ws.close())
  forwardMessage = (raw) => {
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }
    if (msg.t === 'i' && typeof msg.d === 'string') stream.write(msg.d)
    else if (msg.t === 'r' && msg.c > 0 && msg.r > 0) exec.resize({ h: msg.r, w: msg.c }).catch(() => {})
  }
  ws.once('close', closeShell)
  for (const message of pendingMessages.splice(0)) forwardMessage(message)
}

export async function stopWorkspace(wsId) {
  const name = containerName(wsId)
  await startingContainers.get(name)?.container.catch(() => {})
  try {
    await docker.getContainer(name).remove({ force: true })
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

export async function runWorkspaceCommand(wsId: string, command: string, { parse, artifacts }: { parse?: boolean; artifacts?: boolean }) {
  const metadata = readWorkspaceMetadata(wsId)
  if (!metadata?.lang) throw new Error(t('Workspace does not exist'))
  const run = await execIn(wsId, metadata.lang, command, { timeoutSec: 90, artifacts })
  return parse ? { ...run, ...parseTestOutput(run.output, run.exitCode) } : run
}

async function runWorkspaceTests(wsId: string, environment: string, command: string, onProgress?: Progress) {
  const { output, exitCode, timedOut } = await execIn(wsId, environment, command, { timeoutSec: 90, onProgress })
  return { ...parseTestOutput(output, exitCode), timedOut }
}

/** Run tests once against a supplied set of files. */
export async function verifyRun({ language, files, testCommand, onProgress }) {
  const lang = String(language).toLowerCase()
  if (envFor(lang)?.project) {
    return inTemporaryProject(lang, files, (wsId) => runWorkspaceTests(wsId, lang, testCommand, onProgress))
  }
  const verifyWs = `verify-${lang}`
  const sub = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  seedWorkspace(verifyWs, [], { lang })
  const subDir = resolveWorkspacePath(verifyWs, sub)
  fs.mkdirSync(subDir, { recursive: true })
  for (const f of files || []) {
    const p = path.resolve(subDir, f.path.replace(/^[/\\]+/, ''))
    if (!p.startsWith(subDir + path.sep)) continue
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, f.content ?? '')
  }
  try {
    // Use a separate .NET artifact directory per run because the verification container is shared.
    return await runWorkspaceTests(verifyWs, lang, `cd /workspace/${sub} && export ArtifactsPath=/tmp/dotnet-artifacts/${sub} && ${testCommand}`, onProgress)
  } finally {
    fs.rmSync(subDir, { recursive: true, force: true })
  }
}
