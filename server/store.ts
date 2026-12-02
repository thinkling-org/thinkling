import fs from 'node:fs'
import path from 'node:path'
import { replaceFileAtomically } from './atomic-file.ts'
import { dataDirectory } from './data-directory.ts'
import { migrateProjectState } from './project-compat.ts'
import type { PersistedState, ProviderId, Settings } from '../src/domain.ts'

const DATA_DIR = dataDirectory()
const DB_FILE = path.join(DATA_DIR, 'db.json')

fs.mkdirSync(DATA_DIR, { recursive: true })

const DEFAULT_SETTINGS = { provider: 'claude' as ProviderId, model: '', effort: '', claudeBin: '', codexBin: '' }

type StoredState = Partial<Omit<PersistedState, 'settings'>> & {
  settings: Partial<Settings> & typeof DEFAULT_SETTINGS
}
type StateInput = Partial<Omit<StoredState, 'settings'>> & { settings?: Partial<Settings> }

let cache: StoredState | null = null

export class StoredStateError extends Error {
  readonly operation: 'read' | 'write'

  constructor(operation: 'read' | 'write', cause: unknown) {
    super(`Could not ${operation} saved state`, { cause })
    this.operation = operation
  }
}

function normalizedState(data: StateInput): StoredState {
  return migrateProjectState({ ...data, settings: { ...DEFAULT_SETTINGS, ...data.settings } })
}

function readStateFile(): StateInput {
  try {
    const data: unknown = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Saved state must be a JSON object')
    }
    return data as StateInput
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new StoredStateError('read', error)
  }
}

export function readState(): StoredState {
  return cache ??= normalizedState(readStateFile())
}

/** Status and localization can still use defaults if learner data cannot be loaded. */
export function readSettings(): StoredState['settings'] {
  try {
    return readState().settings
  } catch (error) {
    if (error instanceof StoredStateError) return DEFAULT_SETTINGS
    throw error
  }
}

export function writeState(next: StateInput): StoredState {
  // A save must never initialize over an unreadable existing file.
  readState()
  const state = normalizedState(next)
  try {
    replaceFileAtomically(DB_FILE, JSON.stringify(state, null, 1))
  } catch (error) {
    throw new StoredStateError('write', error)
  }
  cache = state
  return state
}

export const DB_PATH = DB_FILE
