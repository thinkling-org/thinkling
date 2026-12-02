// Serve the local API and the production frontend build.
import express from 'express'
import fs from 'node:fs'
import http from 'node:http'
import type { IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { PROJECT_ROOT } from './project-path.ts'
import { providerStatus, runAI } from './providers.ts'
import { readState, writeState } from './store.ts'
import * as P from './prompts.ts'
import { WebSocketServer } from 'ws'
import * as SB from './sandbox.ts'
import { registerDictation } from './dictation.ts'
import { registerSetup, features } from './setup.ts'
import { registerPlugins } from './plugins.ts'
import { initializeLocale, localeForRequest, runWithRequestLocale, t } from './locale.ts'
import { normalizeLocale } from '../src/lib/languages.ts'

const DIST = path.join(PROJECT_ROOT, 'dist')
const routes = express.Router()

// Restrict the API and terminal to local origins.
function localOrigin(origin) {
  if (!origin) return true
  try {
    const h = new URL(origin).hostname
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]'
  } catch {
    return false
  }
}
// --------------------------------------------------------------- state

routes.get('/api/state', (req, res) => res.json(initializeLocale(req)))

routes.put('/api/state', (req, res) => {
  const { body } = req
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
    return res.status(400).json({ error: t('Invalid format') })
  }
  const locale = normalizeLocale(body.settings?.locale) || localeForRequest(req)
  writeState({ ...body, settings: { ...body.settings, locale } })
  res.json({ ok: true })
})

// --------------------------------------------------------------- provider status

routes.get('/api/status', async (req, res) => {
  const s = readState().settings
  const [claude, codex, feat] = await Promise.all([
    providerStatus('claude', s.claudeBin),
    providerStatus('codex', s.codexBin),
    features(req.app.locals.resourceRoot),
  ])
  res.json({ active: s.provider, model: s.model, effort: s.effort, port: req.socket.localPort, providers: { claude, codex }, features: feat })
})

// --------------------------------------------------------------- AI tasks (NDJSON stream)

const TASKS = {
  understand: { build: P.understandTask, system: P.SYSTEM_JSON },
  plan: { build: P.planTask, system: P.SYSTEM_JSON },
  refinePlan: { build: P.refinePlanTask, system: P.SYSTEM_JSON },
  lesson: { build: P.lessonTask, system: P.SYSTEM_JSON },
  gradeOpen: { build: P.gradeOpenTask, system: P.SYSTEM_GRADE },
  reviewCode: { build: P.reviewCodeTask, system: P.SYSTEM_JSON },
  explain: { build: P.explainTask, system: P.SYSTEM_CHAT },
  trace: { build: P.traceTask, system: P.SYSTEM_JSON },
  fixTests: { build: P.fixTestsTask, system: P.SYSTEM_JSON },
  chat: { build: P.chatTask, system: P.SYSTEM_CHAT },
  ping: { build: P.pingTask, system: P.SYSTEM_JSON },
}

interface BuiltTask {
  prompt: string
  schema?: object
  decode?: (data: unknown) => unknown
}

routes.post('/api/ai/:task', async (req, res) => {
  const task = TASKS[req.params.task]
  if (!task) return res.status(404).json({ error: t('Unknown task') })

  let built: BuiltTask
  try {
    built = task.build(req.body || {})
  } catch (err) {
    return res.status(400).json({ error: t('Invalid input: {0}', [err.message]) })
  }

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const send = (obj) => {
    if (!res.writableEnded) res.write(JSON.stringify(obj) + '\n')
  }
  const ctrl = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort()
  })

  const started = Date.now()
  let lastSent = 0
  let lastProgress = { chars: 0, partial: '' }
  const tick = setInterval(() => send({ type: 'progress', chars: lastProgress.chars, elapsed: Date.now() - started }), 1000)

  const s = readState().settings
  const provider = req.body?.provider || s.provider
  const system = P.withResponseLanguage(task.system, localeForRequest(req))
  const effort = req.body?.effort ?? (s.effort || (req.params.task === 'trace' ? 'low' : undefined))
  try {
    const { data, text, usage: tokens } = await runAI({
      provider,
      model: req.body?.model ?? s.model,
      effort,
      binPath: provider === 'codex' ? s.codexBin : s.claudeBin,
      system,
      prompt: built.prompt,
      schema: built.schema,
      signal: ctrl.signal,
      onProgress: (p) => {
        lastProgress = p
        const now = Date.now()
        if (now - lastSent > 250) {
          lastSent = now
          send({ type: 'progress', chars: p.chars, partial: p.partial, elapsed: now - started })
        }
      },
    })
    const elapsed = Date.now() - started
    const bytes = (value: string) => Buffer.byteLength(value, 'utf8')
    const usage = {
      promptBytes: bytes(built.prompt),
      systemBytes: bytes(system),
      schemaBytes: built.schema ? bytes(JSON.stringify(built.schema)) : 0,
      outputBytes: bytes(built.schema ? JSON.stringify(data) : text),
      tokens,
    }
    const result = built.decode ? built.decode(data) : data
    if (process.env.THINKLING_AI_USAGE === '1') {
      console.info('[ai:usage]', JSON.stringify({ task: req.params.task, provider, effort, elapsed, ...usage }))
    }
    send({ type: 'done', data: result, elapsed, usage })
  } catch (err) {
    console.error(`[ai:${req.params.task}]`, err.message)
    send({ type: 'error', message: err.message })
  } finally {
    clearInterval(tick)
    res.end()
  }
})

// --------------------------------------------------------------- Docker sandbox

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req, res))
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
}

/** Stream progress as NDJSON while long-running operations such as image builds complete. */
async function ndjson(res, fn) {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.flushHeaders?.()
  const send = (o) => !res.writableEnded && !res.destroyed && res.write(JSON.stringify(o) + '\n')
  try {
    const data = await fn((msg) => send({ type: 'progress', message: msg }))
    send({ type: 'done', data })
  } catch (err) {
    send({ type: 'error', message: err.message })
  } finally {
    res.end()
  }
}

routes.get('/api/sandbox/status', wrap(async (_req, res) => {
  res.set('Cache-Control', 'no-store')
  return { ...(await SB.dockerStatus()), envs: Object.fromEntries(Object.entries(SB.ENVS).map(([k, v]) => [k, v.label])) }
}))

routes.post('/api/sandbox/prepare', wrap(async (req) => {
  await SB.ensureImage(req.body?.language)
  return { ok: true }
}))

routes.post('/api/sandbox/projects', wrap((req) => SB.prepareProject(req.body?.recipe, req.body?.planId)))

routes.post('/api/sandbox/open', (req, res) =>
  ndjson(res, async (progress) => {
    const { wsId, language, files, reset } = req.body || {}
    SB.safeId(wsId)
    const env = SB.envFor(language)
    if (!env) throw new Error(t('No environment for language: {0}', [language]))
    const seeded = SB.seedWorkspace(wsId, files, { lang: language, reset: !!reset })
    if (reset) await SB.stopWorkspace(wsId)
    await SB.ensureContainer(wsId, language, progress)
    return { seeded, env: env.label, scriptCommand: env.scriptCommand, files: SB.listFiles(wsId) }
  }),
)

routes.get('/api/sandbox/:ws/files', wrap((req) => SB.listFiles(SB.safeId(req.params.ws))))
routes.get('/api/sandbox/:ws/file', wrap((req) => SB.readFile(req.params.ws, req.query.path)))
routes.post('/api/sandbox/:ws/file', wrap((req) => SB.createFile(req.params.ws, req.body?.path)))
routes.put('/api/sandbox/:ws/file', wrap((req) => SB.writeFile(req.params.ws, req.body?.path, req.body?.content)))
routes.delete('/api/sandbox/:ws/file', wrap((req) => (SB.deletePath(req.params.ws, req.query.path), { ok: true })))

routes.post(
  '/api/sandbox/:ws/run',
  wrap(async (req) => {
    const meta = SB.readMeta(req.params.ws)
    if (!meta) throw new Error(t('Workspace does not exist'))
    const run = await SB.execIn(req.params.ws, meta.lang, String(req.body?.cmd || ''), {
      timeoutSec: 90, artifacts: req.body?.artifacts === true,
    })
    return req.body?.parse ? { ...run, ...SB.parseTestOutput(run.output, run.exitCode) } : run
  }),
)

routes.post('/api/sandbox/verify', (req, res) =>
  ndjson(res, (progress) => SB.verifyRun({ ...(req.body || {}), onProgress: progress })),
)

interface ServerOptions {
  host: string
  port: number
  resourceRoot?: string
  systemLanguages?: readonly string[]
  authorize?: (request: IncomingMessage) => boolean
}

export async function startServer({ host, port, resourceRoot = PROJECT_ROOT, systemLanguages, authorize = () => true }: ServerOptions) {
  const app = express()
  app.locals.resourceRoot = resourceRoot
  app.locals.systemLanguages = systemLanguages
  app.use((req, res, next) => {
    if (!authorize(req)) return res.sendStatus(403)
    next()
  })
  app.use('/api', (req, res, next) => {
    if (!localOrigin(req.headers.origin)) return res.status(403).json({ error: t('Origin not allowed') })
    runWithRequestLocale(req, next)
  })
  app.use(express.json({ limit: '5mb' }))

  registerDictation(app, resourceRoot)
  registerSetup(app, resourceRoot)
  registerPlugins(app)
  app.use(routes)

  const index = path.join(DIST, 'index.html')
  const hasFrontend = fs.existsSync(index)
  if (hasFrontend) {
    app.use(express.static(DIST))
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index))
  }

  const server = http.createServer(app)
  const wss = new WebSocketServer({ noServer: true })
  server.on('upgrade', (req, socket, head) => {
    const m = req.url?.match(/^\/api\/sandbox\/([A-Za-z0-9_-]+)\/term$/)
    if (!m || !authorize(req) || !localOrigin(req.headers.origin)) return socket.destroy()
    wss.handleUpgrade(req, socket, head, (ws) => {
      SB.attachShell(m[1], ws).catch((err) => {
        if (ws.readyState !== ws.OPEN) return
        ws.send(`\r\n\x1b[31m${err.message}\x1b[0m\r\n`)
        ws.close()
      })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  return {
    port: (server.address() as AddressInfo).port,
    hasFrontend,
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()))
      for (const ws of wss.clients) ws.terminate()
      wss.close()
      server.closeAllConnections()
      await Promise.all([closed, SB.cleanupAll()])
    },
  }
}
