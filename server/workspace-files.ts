import fs from 'node:fs'
import path from 'node:path'
import type { WorkspaceEntry, WorkspaceFile } from '../src/domain.ts'
import { dataDirectory } from './data-directory.ts'
import { t } from './locale.ts'

export const WORKSPACE_ROOT = path.join(path.resolve(dataDirectory()), 'workspaces')
fs.mkdirSync(WORKSPACE_ROOT, { recursive: true })

export function safeId(id: unknown) {
  const s = String(id || '')
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(s)) throw new Error(t('Invalid workspace ID'))
  return s
}

export function workspaceDirectory(wsId: string) {
  return path.join(WORKSPACE_ROOT, safeId(wsId))
}

function metadataFile(wsId: string) {
  return path.join(WORKSPACE_ROOT, `${safeId(wsId)}.json`)
}

export function readWorkspaceMetadata(wsId: string): { lang: string; updatedAt: number } | null {
  try {
    return JSON.parse(fs.readFileSync(metadataFile(wsId), 'utf8'))
  } catch {
    return null
  }
}

export function resolveWorkspacePath(wsId: string, rel: unknown) {
  const base = workspaceDirectory(wsId)
  const p = path.resolve(base, String(rel || '').replace(/^[/\\]+/, ''))
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error(t('Path is outside the workspace'))
  return p
}

export function initializeWorkspace(wsId: string, starterFiles: () => WorkspaceFile[], { lang, reset }: { lang?: string; reset: boolean }) {
  const directory = workspaceDirectory(wsId)
  const fresh = !fs.existsSync(directory)
  if (fresh || reset) {
    const files = starterFiles().map((file) => ({
      target: resolveWorkspacePath(wsId, file.path),
      content: file.content ?? '',
    }))
    if (reset && !fresh) {
      // Preserve the bind mount while replacing its contents.
      for (const name of fs.readdirSync(directory)) {
        fs.rmSync(path.join(directory, name), { recursive: true, force: true })
      }
    }
    fs.mkdirSync(directory, { recursive: true })
    for (const { target, content } of files) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content)
    }
  }
  if (lang) fs.writeFileSync(metadataFile(wsId), JSON.stringify({ lang, updatedAt: Date.now() }))
  return fresh || reset
}

export function removeWorkspaceFiles(wsId: string) {
  fs.rmSync(workspaceDirectory(wsId), { recursive: true, force: true })
  fs.rmSync(metadataFile(wsId), { force: true })
}

const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git', 'target', '__pycache__', 'obj', 'bin', '.idea', '.vscode'])
/** Output left by manually running scripts in the terminal. */
const TERMINAL_ARTIFACTS_DIR = '.thinkling'

export function listFiles(wsId: string): WorkspaceEntry[] {
  const base = workspaceDirectory(wsId)
  const out: WorkspaceEntry[] = []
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

export function readFile(wsId: string, rel: unknown) {
  const p = resolveWorkspacePath(wsId, rel)
  const st = fs.statSync(p)
  if (st.size > 1_000_000) throw new Error(t('File is too large to edit (>1 MB)'))
  return { content: fs.readFileSync(p, 'utf8'), mtime: st.mtimeMs }
}

export function createFile(wsId: string, rel: unknown) {
  if (typeof rel !== 'string' || !rel.trim() || /^[/\\]/.test(rel) || /[\x00<>:"|?*]/.test(rel)) {
    throw new Error(t('Enter a valid relative file path'))
  }
  const normalized = rel.replaceAll('\\', '/')
  if (normalized.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(t('Enter a valid relative file path'))
  }
  const p = resolveWorkspacePath(wsId, normalized)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  try {
    fs.writeFileSync(p, '', { flag: 'wx' })
  } catch (err) {
    if (err.code === 'EEXIST') throw new Error(t('A file or folder already exists at this path'))
    throw err
  }
  return { mtime: fs.statSync(p).mtimeMs }
}

export function writeFile(wsId: string, rel: unknown, content: string) {
  const p = resolveWorkspacePath(wsId, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, content ?? '')
  return { mtime: fs.statSync(p).mtimeMs }
}

export function deletePath(wsId: string, rel: unknown) {
  const p = resolveWorkspacePath(wsId, rel)
  if (p === workspaceDirectory(wsId)) throw new Error(t('Cannot delete the workspace root'))
  fs.rmSync(p, { recursive: true, force: true })
}
