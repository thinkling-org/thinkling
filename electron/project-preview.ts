import { BrowserWindow, ipcMain, session, WebContentsView } from 'electron'
import type { Session, WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import type { PreviewBounds, ProjectRun } from '../src/lib/project-preview.ts'
import { validBrowserChecks } from '../src/lib/project-checks.ts'
import type { BrowserCheck } from '../src/lib/project-checks.ts'
import type { TestRun, WorkspaceFile } from '../src/domain.ts'
import { isProjectEnvironment, projectSourcePath } from '../src/lib/project-recipe.ts'
import { servePreview } from './project-preview-server.ts'
import { checkProjectInBrowser } from './browser-checks.ts'

type PreviewServer = Awaited<ReturnType<typeof servePreview>>

function sameOrigin(url: string, origin: string) {
  return URL.parse(url)?.origin === origin
}

function secureSession(name: string, server: PreviewServer) {
  const { origin, token } = server
  const isolated = session.fromPartition(name)
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  const cancelDownload = (event: Electron.Event) => event.preventDefault()
  isolated.on('will-download', cancelDownload)
  isolated.webRequest.onBeforeRequest((details, respond) => respond({ cancel: !sameOrigin(details.url, origin) }))
  isolated.webRequest.onBeforeSendHeaders((details, respond) => {
    if (!sameOrigin(details.url, origin)) return respond({ cancel: true })
    respond({ requestHeaders: { ...details.requestHeaders, 'x-thinkling-preview': token } })
  })
  return {
    isolated,
    close() {
      isolated.removeListener('will-download', cancelDownload)
      isolated.webRequest.onBeforeRequest(null)
      isolated.webRequest.onBeforeSendHeaders(null)
    },
  }
}

function protectPage(page: WebContents, server: PreviewServer) {
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  const checkNavigation = (event: Electron.Event<{ url: string }>) => {
    if (!sameOrigin(event.url, server.origin)) event.preventDefault()
  }
  page.on('will-frame-navigate', checkNavigation)
  page.on('will-redirect', checkNavigation)
}

function previewPreferences(isolated: Session) {
  return { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false } as const
}

const compileError = (error: string, unavailable = false): TestRun =>
  ({ results: [], compileError: error, exitCode: unavailable ? -1 : 1 })

async function checkPublishedProject(server: PreviewServer, checks: BrowserCheck[]) {
  const connection = secureSession('thinkling-vue-verification', server)
  const window = new BrowserWindow({
    show: false, width: 900, height: 720,
    webPreferences: { ...previewPreferences(connection.isolated), backgroundThrottling: false, devTools: false },
  })
  try {
    protectPage(window.webContents, server)
    return await checkProjectInBrowser(window.webContents, `${server.origin}/`, checks)
  } finally {
    window.destroy()
    connection.close()
  }
}

function createPreview(owner: BrowserWindow, workspace: string, server: PreviewServer, assess: typeof checkPublishedProject) {
  const connection = secureSession('thinkling-lesson-preview', server)
  const view = new WebContentsView({ webPreferences: previewPreferences(connection.isolated) })
  const page = view.webContents
  protectPage(page, server)
  view.setVisible(false)
  owner.contentView.addChildView(view)
  const address = `${server.origin}/`
  let busy = false
  let rendered = false
  let closed = false
  return {
    id: randomUUID(), address,
    resize(bounds: PreviewBounds) {
      if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) {
        throw new Error('Invalid preview bounds')
      }
      const [windowWidth, windowHeight] = owner.getContentSize()
      const zoom = owner.webContents.getZoomFactor()
      const x = Math.max(0, Math.round(bounds.x * zoom))
      const y = Math.max(0, Math.round(bounds.y * zoom))
      const width = Math.min(windowWidth - x, Math.round(bounds.width * zoom))
      const height = Math.min(windowHeight - y, Math.round(bounds.height * zoom))
      if (width > 0 && height > 0) view.setBounds({ x, y, width, height })
      view.setVisible(width > 0 && height > 0)
    },
    async run(checks?: BrowserCheck[]): Promise<ProjectRun> {
      if (busy) throw new Error('Preview is building')
      if (checks !== undefined && !validBrowserChecks(checks)) throw new Error('Invalid browser checks')
      busy = true
      try {
        const { buildProjectWorkspace } = await import('../server/sandbox.ts')
        const build = await buildProjectWorkspace(workspace)
        if (closed) throw new Error('Preview is closed')
        if ('error' in build) return { rendered, run: compileError(build.error, build.unavailable) }
        server.publish(build.assets)
        await page.loadURL(address)
        rendered = true
        return { rendered, ...(checks && { run: await assess(server, checks) }) }
      } finally {
        busy = false
      }
    },
    devTools() { if (rendered) page.openDevTools({ mode: 'detach', title: 'Thinkling · Vue' }) },
    close() {
      closed = true
      if (!owner.isDestroyed()) owner.contentView.removeChildView(view)
      if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
      connection.close()
      server.close()
    },
  }
}

function validateFiles(files: unknown): asserts files is WorkspaceFile[] {
  if (!Array.isArray(files) || !files.length || files.length > 220 || files.some((file) =>
    !projectSourcePath(file?.path) || typeof file.content !== 'string' || file.content.length > 500_000)
    || files.reduce((total, file) => total + Buffer.byteLength(file.content), 0) > 4_000_000) {
    throw new Error('Invalid project')
  }
}

export function registerProjectPreview(owner: BrowserWindow, hostOrigin: string) {
  const caller = owner.webContents
  let active: ReturnType<typeof createPreview> | undefined
  let generation = 0
  let disposed = false
  let pendingCheck: Promise<unknown> = Promise.resolve()
  function assess(server: PreviewServer, checks: BrowserCheck[]) {
    const result = pendingCheck.then(() => {
      if (disposed) throw new Error('Preview is closed')
      return checkPublishedProject(server, checks)
    })
    pendingCheck = result.catch(() => {})
    return result
  }
  function closeActive() {
    const preview = active
    active = undefined
    preview?.close()
  }
  function getPreview(id: unknown) {
    if (!active || active.id !== id) throw new Error('Preview is closed')
    return active
  }
  const handlers = {
    async open(workspace: unknown) {
      if (typeof workspace !== 'string' || !/^[\w-]{1,80}$/.test(workspace)) throw new Error('Invalid workspace')
      const current = ++generation
      closeActive()
      const server = await servePreview()
      try {
        if (disposed || generation !== current) throw new Error('Preview is closed')
        active = createPreview(owner, workspace, server, assess)
        return { id: active.id, address: active.address }
      } catch (error) {
        server.close()
        throw error
      }
    },
    resize: (id: unknown, bounds: PreviewBounds) => getPreview(id).resize(bounds),
    run: (id: unknown, checks?: BrowserCheck[]) => getPreview(id).run(checks),
    devTools: (id: unknown) => getPreview(id).devTools(),
    close(id: unknown) { if (active?.id === id) closeActive() },
    async verify(files: unknown, checks: unknown, environment?: unknown) {
      validateFiles(files)
      if (!validBrowserChecks(checks)) throw new Error('Invalid browser checks')
      const selectedEnvironment = isProjectEnvironment(environment) ? environment : undefined
      if (environment !== undefined && !selectedEnvironment) throw new Error('Invalid project environment')
      const { buildProjectSnapshot } = await import('../server/sandbox.ts')
      const build = await buildProjectSnapshot(files, selectedEnvironment)
      if ('error' in build) return compileError(build.error, build.unavailable)
      const server = await servePreview()
      try {
        server.publish(build.assets)
        return await assess(server, checks)
      } finally {
        server.close()
      }
    },
  }
  for (const [action, handle] of Object.entries(handlers)) {
    ipcMain.handle(`project-preview:${action}`, (event, ...args: unknown[]) => {
      if (disposed || event.sender !== caller || event.senderFrame !== caller.mainFrame
        || !sameOrigin(event.senderFrame.url, hostOrigin)) throw new Error('Preview request not allowed')
      return (handle as (...args: unknown[]) => unknown)(...args)
    })
  }
  function dispose() {
    if (disposed) return
    disposed = true
    closeActive()
    for (const action of Object.keys(handlers)) ipcMain.removeHandler(`project-preview:${action}`)
  }
  owner.once('closed', dispose)
  caller.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) {
      generation++
      closeActive()
    }
  })
  return dispose
}
