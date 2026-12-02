import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerProjectPreview } from '../../electron/project-preview.ts'
import type { BrowserCheck } from '../../src/lib/project-checks.ts'

const { handlers, buildWorkspace, buildSnapshot, checkBrowser } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  buildWorkspace: vi.fn(), buildSnapshot: vi.fn(), checkBrowser: vi.fn(),
}))

vi.mock('../../server/sandbox.ts', () => ({ buildProjectWorkspace: buildWorkspace, buildProjectSnapshot: buildSnapshot }))
vi.mock('../../electron/browser-checks.ts', () => ({ checkProjectInBrowser: checkBrowser }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')

  class TestContents extends EventEmitter {
    setWindowOpenHandler() {}
    async loadURL() {}
    openDevTools = vi.fn()
    isDestroyed() { return false }
    close = vi.fn()
  }

  return {
    WebContentsView: class {
      webContents = new TestContents()
      setVisible = vi.fn()
      setBounds = vi.fn()
    },
    BrowserWindow: class {
      webContents = new TestContents()
      destroy() {}
    },
    ipcMain: {
      handle: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler),
      removeHandler: (name: string) => handlers.delete(name),
    },
    session: {
      fromPartition: () => Object.assign(new EventEmitter(), {
        setPermissionCheckHandler() {},
        setPermissionRequestHandler() {},
        webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {} },
      }),
    },
  }
})

const origin = 'http://127.0.0.1:3141'
const workspace = 'reading-list'
const source = [{ path: 'src/App.vue', content: '<template><h1>Books</h1></template>' }]
const assets = [{ path: 'index.html', mime: 'text/html', content: Buffer.from('<h1>Books</h1>') }]
const checks: BrowserCheck[] = [{
  name: 'Shows the heading', steps: [{ action: 'expectText', selector: 'h1', value: 'Books' }],
}]
const passed = { exitCode: 0, results: [{ name: 'Shows the heading', ok: true }] }
let dispose: () => void

function setup() {
  const page = Object.assign(new EventEmitter(), { mainFrame: { url: origin }, getZoomFactor: () => 1 })
  const contentView = { addChildView: vi.fn(), removeChildView: vi.fn() }
  const owner = Object.assign(new EventEmitter(), {
    webContents: page, contentView, getContentSize: () => [800, 600], isDestroyed: () => false,
  })
  dispose = registerProjectPreview(owner as unknown as BrowserWindow, origin)

  const event = { sender: page, senderFrame: page.mainFrame }
  function call(action: string, ...args: unknown[]) {
    return handlers.get(`project-preview:${action}`)!(event, ...args)
  }

  return { call, page, contentView }
}

beforeEach(() => {
  buildWorkspace.mockReset().mockResolvedValue({ assets })
  buildSnapshot.mockReset().mockResolvedValue({ assets })
  checkBrowser.mockReset().mockResolvedValue(passed)
})
afterEach(() => dispose?.())

describe('desktop project preview', () => {
  it('builds and checks a workspace, keeps the last preview on failure and closes it on navigation', async () => {
    const { call, page, contentView } = setup()
    const { id, address } = await call('open', workspace) as { id: string; address: string }
    const view = contentView.addChildView.mock.calls[0][0]
    expect(view.setVisible).toHaveBeenLastCalledWith(false)
    call('resize', id, { x: 650, y: 440, width: 400, height: 300 })
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 650, y: 440, width: 150, height: 160 })
    expect(view.setVisible).toHaveBeenLastCalledWith(true)

    await expect(call('run', id, checks)).resolves.toEqual({ rendered: true, run: passed })
    expect(buildWorkspace).toHaveBeenCalledWith(workspace)
    expect(checkBrowser).toHaveBeenCalledWith(expect.anything(), address, checks)
    call('devTools', id)
    expect(view.webContents.openDevTools).toHaveBeenCalledOnce()

    buildWorkspace.mockResolvedValueOnce({ error: 'Docker is unavailable', unavailable: true })
    await expect(call('run', id)).resolves.toEqual({
      rendered: true, run: { exitCode: -1, results: [], compileError: 'Docker is unavailable' },
    })
    expect((await fetch(address)).status).toBe(403)

    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(view.webContents.close).toHaveBeenCalledOnce()
    expect(contentView.removeChildView).toHaveBeenCalledWith(view)
    expect(() => call('run', id)).toThrow('Preview is closed')
    dispose()
    expect(handlers.size).toBe(0)
  })

  it('checks a project snapshot from the owner while rejecting a different frame and invalid inputs', async () => {
    const { call, page } = setup()
    const open = handlers.get('project-preview:open')!
    expect(() => open({ sender: page, senderFrame: { url: origin } }, workspace)).toThrow('Preview request not allowed')
    await expect(call('open', 'invalid workspace')).rejects.toThrow('Invalid workspace')
    await expect(call('verify', [], checks, 'project-image')).rejects.toThrow('Invalid project')
    await expect(call('verify', source, [], 'project-image')).rejects.toThrow('Invalid browser checks')
    await expect(call('verify', source, checks, '')).rejects.toThrow('Invalid project environment')

    await expect(call('verify', source, checks, 'project-image')).resolves.toEqual(passed)
    expect(buildSnapshot).toHaveBeenCalledExactlyOnceWith(source, 'project-image')
  })
})
