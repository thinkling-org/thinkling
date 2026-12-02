import type { PersistedState } from '../domain.ts'
import { getJSON, putJSON } from './api.ts'
import { normalizeLocale, preferredLocale } from './languages.ts'

type SavedState = Partial<Omit<PersistedState, 'stats' | 'settings'>> & {
  stats?: Partial<PersistedState['stats']>
  settings?: Partial<PersistedState['settings']>
}

export function emptyLearnerState(): PersistedState {
  return {
    profile: null,
    plan: null,
    lessons: {},
    flashcards: [],
    weakSpots: [],
    stats: { xp: 0, streak: 0, lastActiveDay: null, history: [], daily: {} },
    settings: {
      provider: 'claude', model: '', effort: '', prefs: {}, claudeBin: '', codexBin: '',
      sound: true, volume: 0.6, jsRuntime: 'browser', setupDone: false,
      locale: preferredLocale(globalThis.navigator?.languages || []),
    },
  }
}

export async function loadLearnerState(): Promise<PersistedState> {
  const saved = await getJSON<SavedState>('/api/state')
  const defaults = emptyLearnerState()
  const settings = { ...defaults.settings, ...saved.settings }
  settings.locale = normalizeLocale(settings.locale) || defaults.settings.locale
  // Existing installations with a learning plan can skip setup.
  if (saved.settings?.setupDone === undefined && saved.plan) settings.setupDone = true

  return {
    profile: saved.profile ?? defaults.profile,
    plan: saved.plan ?? defaults.plan,
    lessons: saved.lessons ?? defaults.lessons,
    flashcards: saved.flashcards ?? defaults.flashcards,
    weakSpots: saved.weakSpots ?? defaults.weakSpots,
    stats: { ...defaults.stats, ...saved.stats },
    settings,
  }
}

export function createLearnerStateSaver(readSnapshot: () => PersistedState) {
  let scheduled: ReturnType<typeof setTimeout> | null = null
  let pending: Promise<unknown> = Promise.resolve()

  function flush() {
    if (scheduled === null) return pending
    clearTimeout(scheduled)
    scheduled = null
    pending = pending.catch(() => {}).then(() => putJSON('/api/state', readSnapshot()))
    return pending
  }

  function schedule() {
    clearTimeout(scheduled)
    scheduled = setTimeout(() => { void flush().catch(console.error) }, 400)
  }

  return {
    schedule,
    flush,
    saveNow() {
      schedule()
      return flush()
    },
  }
}
