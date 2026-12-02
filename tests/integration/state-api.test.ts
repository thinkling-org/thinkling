import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import type { startServer } from '../../server/app.ts'

const { spawnCli, dockerResult, inspectImage, buildImage, followImageBuild, inspectContainer, createContainer } = vi.hoisted(() => ({
  spawnCli: vi.fn(),
  dockerResult: vi.fn<() => { output: string; exitCode: number }>(),
  inspectImage: vi.fn(),
  buildImage: vi.fn(),
  followImageBuild: vi.fn(),
  inspectContainer: vi.fn(),
  createContainer: vi.fn(),
}))

vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  execFileSync: () => { throw new Error('CLI discovery is disabled in this test') },
  spawn: spawnCli,
}))

vi.mock('dockerode', () => ({
  default: class {
    image = ''
    modem = {
      demuxStream: (source: PassThrough, stdout: PassThrough) => source.pipe(stdout),
      followProgress: followImageBuild,
    }
    buildImage = buildImage
    createContainer = createContainer

    getImage(image: string) {
      this.image = image
      return { inspect: inspectImage }
    }

    getContainer() {
      return {
        inspect: () => inspectContainer(this.image),
        remove: async () => {},
        exec: async () => {
          const { output, exitCode } = dockerResult()
          return {
            start: async () => {
              const stream = new PassThrough()
              setImmediate(() => stream.end(output))
              return stream
            },
            inspect: async () => ({ ExitCode: exitCode }),
          }
        },
      }
    }

    async listContainers() {
      return []
    }
  },
}))

let dataDirectory: string
let server: Awaited<ReturnType<typeof startServer>> | undefined

beforeEach(async () => {
  spawnCli.mockReset()
  dockerResult.mockReset()
  inspectImage.mockReset().mockResolvedValue({})
  buildImage.mockReset()
  followImageBuild.mockReset()
  inspectContainer.mockReset().mockImplementation(async (image: string) => ({
    Config: { Image: image, Labels: { 'codenoms.hardened': '1' } },
    State: { Running: true },
  }))
  createContainer.mockReset()
  dataDirectory = await mkdtemp(join(tmpdir(), 'codenoms-state-test-'))
  vi.stubEnv('THINKLING_DATA', dataDirectory)
})

afterEach(async () => {
  try {
    await server?.close()
    server = undefined
    await rm(join(dataDirectory, 'db.json'), { force: true })
    await rmdir(join(dataDirectory, 'workspaces'))
    await rmdir(dataDirectory)
  } finally {
    vi.unstubAllEnvs()
  }
})

async function runServer(systemLanguages?: readonly string[]) {
  vi.resetModules()
  const { startServer } = await import('../../server/app.ts')
  server = await startServer({ host: '127.0.0.1', port: 0, systemLanguages })
  return `http://127.0.0.1:${server.port}`
}

function respondFromCli(output: string) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  })
  let input = ''
  child.stdin.setEncoding('utf8').on('data', (chunk: string) => { input += chunk })
  child.stdin.on('finish', () => {
    child.stdout.end(output)
    child.stderr.end()
    child.emit('close', 0)
  })
  spawnCli.mockReturnValueOnce(child)
  return () => input
}

function saveState(origin: string, state: object) {
  return fetch(`${origin}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  })
}

describe('state API', () => {
  it.each(['{"stats":', 'null'])('keeps an unreadable saved file intact until a valid state is restored (%s)', async (unreadable) => {
    const file = join(dataDirectory, 'db.json')
    await writeFile(file, unreadable)
    const origin = await runServer(['en'])

    const deniedSave = await saveState(origin, { stats: { xp: 0 } })
    expect(deniedSave.status).toBe(503)
    expect(await deniedSave.json()).toEqual({ error: "Couldn't load saved state" })
    expect((await fetch(`${origin}/api/state`)).status).toBe(503)
    expect(await readFile(file, 'utf8')).toBe(unreadable)

    await writeFile(file, JSON.stringify({ stats: { xp: 81 } }))
    const loaded = await fetch(`${origin}/api/state`)
    expect(loaded.status).toBe(200)
    expect(await loaded.json()).toMatchObject({ stats: { xp: 81 }, settings: { locale: 'en' } })
    expect((await saveState(origin, { stats: { xp: 90 } })).ok).toBe(true)
    expect(JSON.parse(await readFile(file, 'utf8')).stats.xp).toBe(90)
  })

  it('loads saved Vue workspaces through the shared project mode without changing their IDs', async () => {
    const starter = [{ path: 'src/App.vue', content: '<template><h1>Books</h1></template>' }]
    const oldState = {
      settings: { locale: 'en' },
      plan: { framework: 'vue', language: 'javascript', createdAt: 123 },
      lessons: {
        first: {
          format: 4, runtime: 'vue', exercises: [
            { id: 'first-vue-old-e0', type: 'code', runtime: 'vue', files: starter },
            { id: 'first-v4-e1', type: 'open' },
          ],
        },
      },
    }
    await writeFile(join(dataDirectory, 'db.json'), JSON.stringify(oldState))
    const origin = await runServer(['en'])
    const read = async () => (await fetch(`${origin}/api/state`)).json()
    const migrated = await read()
    expect(migrated.plan).toMatchObject({
      createdAt: 123, project: { toolchain: 'npm', options: ['--template', 'vue', '--no-interactive'] },
    })
    expect(migrated.lessons.first).toMatchObject({
      runtime: 'project', projectRecipe: JSON.stringify(migrated.plan.project),
      exercises: [
        { id: 'first-vue-old-e0', runtime: 'project', environment: 'vue-preview', files: starter },
        { id: 'first-v4-e1', type: 'open' },
      ],
    })
    expect((await saveState(origin, migrated)).ok).toBe(true)
    expect(await read()).toEqual(migrated)

    await saveState(origin, { ...migrated, plan: { ...migrated.plan, project: null } })
    expect((await read()).plan.project).toBeNull()
  })

  it('persists the detected desktop locale and reuses it after restarting the server', async () => {
    const firstServer = await runServer(['und', 'pl-pl'])
    const firstState = await fetch(`${firstServer}/api/state`, { headers: { 'Accept-Language': 'en-US' } })
    expect(firstState.status).toBe(200)
    expect(await firstState.json()).toMatchObject({ settings: { locale: 'pl-PL' } })

    await server!.close()

    const restarted = await runServer(['de-DE'])
    const savedState = await fetch(`${restarted}/api/state`)
    expect(await savedState.json()).toMatchObject({ settings: { locale: 'pl-PL' } })
  })

  it('uses HTTP language preferences when no desktop locales are available', async () => {
    const origin = await runServer()
    const response = await fetch(`${origin}/api/state`, {
      headers: { 'Accept-Language': 'fr-CA;q=0.9,en;q=0.5' },
    })

    expect(await response.json()).toMatchObject({ settings: { locale: 'fr-CA' } })
  })

  it('defaults to English and translates API errors after the user saves another language', async () => {
    const origin = await runServer([])
    const initial = await fetch(`${origin}/api/state`, { headers: { 'Accept-Language': 'und' } })
    expect(await initial.json()).toMatchObject({ settings: { locale: 'en' } })

    const save = await saveState(origin, { settings: { locale: 'pl-pl' }, weakSpots: ['Promise rejection'] })
    expect(save.status).toBe(200)

    for (const body of [undefined, '[]', '{}']) {
      const invalid = await fetch(`${origin}/api/state`, {
        method: 'PUT',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body,
      })
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toEqual({ error: 'Zły format' })
    }

    const savedState = await fetch(`${origin}/api/state`)
    expect(await savedState.json()).toMatchObject({ settings: { locale: 'pl-PL' }, weakSpots: ['Promise rejection'] })
  })

  it('updates provider descriptions when the user changes the interface language', async () => {
    const origin = await runServer(['en'])
    const english = await fetch(`${origin}/api/providers/claude/models`)
    expect(await english.json()).toMatchObject({
      models: expect.arrayContaining([{ id: 'fable', label: 'Fable', description: 'Most capable model for lessons and feedback.', efforts: expect.any(Array) }]),
    })

    const save = await saveState(origin, { settings: { locale: 'pl' } })
    expect(save.status).toBe(200)

    const polish = await fetch(`${origin}/api/providers/claude/models`)
    expect(await polish.json()).toMatchObject({
      models: expect.arrayContaining([{ id: 'fable', label: 'Fable', description: 'Najmocniejszy model, najlepsza jakość lekcji i ocen.', efforts: expect.any(Array) }]),
    })
  })

  it('localizes cached Codex model options in the current language', async () => {
    const origin = await runServer(['en'])
    await saveState(origin, { settings: { codexBin: process.execPath, locale: 'en' } })
    respondFromCli(JSON.stringify({ models: [{ slug: 'fixture-model', supported_reasoning_levels: [{ effort: 'low' }] }] }))

    const english = await fetch(`${origin}/api/providers/codex/models`)
    expect(await english.json()).toMatchObject({ models: [{ id: 'fixture-model', efforts: [{ id: 'low', label: 'Low' }] }] })

    await saveState(origin, { settings: { codexBin: process.execPath, locale: 'pl' } })
    const polish = await fetch(`${origin}/api/providers/codex/models`)

    expect(await polish.json()).toMatchObject({ models: [{ id: 'fixture-model', efforts: [{ id: 'low', label: 'Niski' }] }] })
    expect(spawnCli).toHaveBeenCalledTimes(1)
  })
})

describe('AI request localization', () => {
  it('sends English instructions and requests the saved response language even when the UI falls back to English', async () => {
    const origin = await runServer(['en'])
    await saveState(origin, { settings: { claudeBin: process.execPath, locale: 'fr-CA' } })
    const prompt = respondFromCli(`${JSON.stringify({ type: 'result', result: 'Une promesse représente un résultat futur.' })}\n`)

    const response = await fetch(`${origin}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': 'pl' },
      body: JSON.stringify({ question: 'Comment fonctionne une promesse?', context: 'JavaScript promises' }),
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Une promesse représente un résultat futur.')
    const args: string[] = spawnCli.mock.calls[0][1]
    const system = args[args.indexOf('--system-prompt') + 1]
    expect(system).toContain('You are Thinkling, a programming tutor.')
    expect(system).toContain('Response language: Canadian French (fr-CA).')
    expect(system).toContain('Keep JSON keys, schema enum values, programming syntax and identifiers unchanged.')
    expect(prompt()).toContain('Answer the learner\'s follow-up in the context of the exercise.')
    expect(prompt()).toContain('Comment fonctionne une promesse?')
  })
})

describe('sandbox verification API', () => {
  it('keeps the timeout flag when a container is killed after reporting a passing test', async () => {
    const origin = await runServer(['en'])
    dockerResult.mockReturnValueOnce({ output: 'PASS doubles 3\n', exitCode: 137 })

    try {
      const response = await fetch(`${origin}/api/sandbox/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: 'python', files: [{ path: 'test.py', content: '' }], testCommand: 'python test.py' }),
      })
      const [event] = (await response.text()).trim().split('\n').map((line) => JSON.parse(line))
      expect(event).toMatchObject({ type: 'done', data: { exitCode: 137, timedOut: true } })
    } finally {
      const workspaces = join(dataDirectory, 'workspaces')
      await rm(join(workspaces, 'verify-python.json'), { force: true })
      await rmdir(join(workspaces, 'verify-python'))
    }
  })
})

describe('sandbox image preparation API', () => {
  it('shares a background build and its progress with a lesson and reuses the finished image', async () => {
    const origin = await runServer(['en'])
    const { ensureImage } = await import('../../server/sandbox.ts')
    const started = Promise.withResolvers<(error: Error | null, output: unknown[]) => void>()
    const prepare = (language: string) => fetch(`${origin}/api/sandbox/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language }),
    })
    expect((await prepare('constructor')).status).toBe(400)
    inspectImage.mockRejectedValueOnce(new Error('Image missing'))
    buildImage.mockResolvedValue(new PassThrough())
    followImageBuild.mockImplementation((_stream, complete, progress) => {
      progress({ status: 'Pulling base image' })
      started.resolve(complete)
    })

    const background = prepare('javascript')
    const completeBuild = await started.promise
    const progress = vi.fn()
    const lesson = ensureImage('typescript', progress)
    completeBuild(null, [])

    expect(progress).toHaveBeenCalledWith('Pulling base image')
    await expect(lesson).resolves.toMatchObject({ label: 'Node 22 + TypeScript' })
    expect(await (await background).json()).toEqual({ ok: true })
    expect(await (await prepare('typescript')).json()).toEqual({ ok: true })
    expect(buildImage).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ t: 'codenoms/node:2' }))
  })
})

describe('sandbox file creation API', () => {
  it('creates nested files, rejects invalid paths and preserves existing file contents on conflict', async () => {
    const origin = await runServer(['en'])
    const url = `${origin}/api/sandbox/editor-files/file`
    const request = (path: unknown, method = 'POST', content?: string) => fetch(url, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, content }),
    })
    try {
      for (const path of ['', undefined, '../escape.txt', '/absolute.txt', 'C:\\outside.txt', 'src/../escape.txt', 'src/']) {
        const invalid = await request(path)
        expect(invalid.status).toBe(400)
        expect(await invalid.json()).toEqual({ error: 'Enter a valid relative file path' })
      }
      const created = await request('src/helper.txt')
      expect(created.status).toBe(200)
      expect(await created.json()).toEqual({ mtime: expect.any(Number) })
      const listed = await fetch(`${origin}/api/sandbox/editor-files/files`)
      expect(await listed.json()).toContainEqual(expect.objectContaining({ path: 'src/helper.txt', dir: false, size: 0 }))
      const initial = await fetch(`${url}?path=src%2Fhelper.txt`)
      expect(await initial.json()).toMatchObject({ content: '' })
      expect((await request('src/helper.txt', 'PUT', 'keep my work')).status).toBe(200)
      const duplicate = await request('src/helper.txt')
      expect(duplicate.status).toBe(400)
      expect(await duplicate.json()).toEqual({ error: 'A file or folder already exists at this path' })
      const saved = await fetch(`${url}?path=src%2Fhelper.txt`)
      expect(await saved.json()).toMatchObject({ content: 'keep my work' })
      const directory = await request('src')
      expect(directory.status).toBe(400)
    } finally {
      const workspace = join(dataDirectory, 'workspaces', 'editor-files')
      await rm(join(workspace, 'src', 'helper.txt'), { force: true })
      await rmdir(join(workspace, 'src'))
      await rmdir(workspace)
    }
  })
})

describe('sandbox workspace lifecycle', () => {
  it('keeps the existing draft when Docker cannot replace the container during reset', async () => {
    const origin = await runServer(['en'])
    const { removeWorkspaceFiles } = await import('../../server/workspace-files.ts')
    const wsId = 'reset-draft'
    const open = async (content: string, reset = false) => {
      const response = await fetch(`${origin}/api/sandbox/open`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wsId, language: 'python', files: [{ path: 'main.py', content }], reset }),
      })
      return (await response.text()).trim().split('\n').map((line) => JSON.parse(line)).at(-1)
    }
    const read = async () => (await fetch(`${origin}/api/sandbox/${wsId}/file?path=main.py`)).json()

    try {
      await expect(open('saved draft')).resolves.toMatchObject({ type: 'done' })
      inspectContainer.mockRejectedValueOnce(new Error('Container removed'))
      createContainer.mockRejectedValueOnce(new Error('Docker unavailable'))

      await expect(open('starter code', true)).resolves.toMatchObject({ type: 'error', message: 'Docker unavailable' })
      await expect(read()).resolves.toMatchObject({ content: 'saved draft' })

      await expect(open('starter code', true)).resolves.toMatchObject({ type: 'done' })
      await expect(read()).resolves.toMatchObject({ content: 'starter code' })
    } finally {
      removeWorkspaceFiles(wsId)
    }
  })

  it('shares a pending container when the editor and terminal open the same workspace', async () => {
    await runServer(['en'])
    const { ensureContainer } = await import('../../server/sandbox.ts')
    const { removeWorkspaceFiles } = await import('../../server/workspace-files.ts')
    const wsId = 'shared-container'
    const container = { start: vi.fn().mockResolvedValue(undefined) }
    inspectContainer.mockRejectedValue(new Error('Container missing'))
    createContainer.mockResolvedValue(container)

    try {
      const [editor, terminal] = await Promise.all([ensureContainer(wsId, 'python'), ensureContainer(wsId, 'python')])
      expect(editor).toBe(terminal)
      expect(createContainer).toHaveBeenCalledTimes(1)
      expect(container.start).toHaveBeenCalledTimes(1)
    } finally {
      removeWorkspaceFiles(wsId)
    }
  })

  it('forwards terminal input received while Docker is still opening the shell', async () => {
    await runServer(['en'])
    const { attachShell, seedWorkspace } = await import('../../server/sandbox.ts')
    const { removeWorkspaceFiles } = await import('../../server/workspace-files.ts')
    const wsId = 'starting-shell'
    const stream = new PassThrough()
    const write = vi.spyOn(stream, 'write')
    const socket = Object.assign(new EventEmitter(), { readyState: 1, send: vi.fn(), close: vi.fn() })
    inspectContainer.mockRejectedValue(new Error('Container missing'))
    createContainer.mockResolvedValue({
      start: async () => {},
      exec: async () => ({ start: async () => stream }),
    })

    try {
      seedWorkspace(wsId, [], { lang: 'python' })
      const attaching = attachShell(wsId, socket as unknown as WebSocket)
      socket.emit('message', Buffer.from(JSON.stringify({ t: 'i', d: 'pytest\r' })))
      expect(write).not.toHaveBeenCalled()

      await attaching

      expect(write).toHaveBeenCalledWith('pytest\r')
    } finally {
      socket.emit('close')
      removeWorkspaceFiles(wsId)
    }
  })
})
