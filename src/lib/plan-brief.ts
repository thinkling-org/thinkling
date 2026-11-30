// The learner's corrections to Claude's reading of a plan description (Start screen),
// and a rough size estimate shown before the plan is generated.
import type { BriefItem, BriefStatus, PlanBrief, PlanUnderstanding } from '../domain.ts'

export const BRIEF_STATUSES: readonly BriefStatus[] = ['refresh', 'basics', 'skip']

/** Deadline answers; 0 means "I don't know". */
export const DEADLINE_WEEKS = [1, 2, 4, 0] as const

/** Corrections survive a new reading: they are keyed by kind and name, not by position. */
export interface BriefOverrides {
  items: Record<string, BriefStatus>
  formatsOff: Record<string, boolean>
  /** Weeks; 0 = "I don't know"; undefined = not answered. */
  deadlineWeeks?: number
}

export const itemKey = (kind: 'technology' | 'topic', name: string) => `${kind}:${name.trim().toLowerCase()}`
const formatKey = (label: string) => label.trim().toLowerCase()

export function nextStatus(status: BriefStatus): BriefStatus {
  return BRIEF_STATUSES[(BRIEF_STATUSES.indexOf(status) + 1) % BRIEF_STATUSES.length]
}

export const emptyOverrides = (): BriefOverrides => ({ items: {}, formatsOff: {} })

function withOverrides(kind: 'technology' | 'topic', items: readonly BriefItem[], overrides: BriefOverrides): BriefItem[] {
  return items.map((item) => ({ name: item.name, status: overrides.items[itemKey(kind, item.name)] ?? item.status }))
}

/** Claude's reading with the learner's corrections applied. */
export function applyOverrides(understanding: PlanUnderstanding, overrides: BriefOverrides): PlanBrief {
  return {
    level: understanding.level,
    goal: understanding.goal,
    technologies: withOverrides('technology', understanding.technologies, overrides),
    topics: withOverrides('topic', understanding.topics, overrides),
    formats: understanding.formats.map((label) => ({ label, on: !overrides.formatsOff[formatKey(label)] })),
    deadlineWeeks: overrides.deadlineWeeks ? overrides.deadlineWeeks : null,
  }
}

export function toggleFormat(overrides: BriefOverrides, label: string): BriefOverrides {
  const key = formatKey(label)
  return { ...overrides, formatsOff: { ...overrides.formatsOff, [key]: !overrides.formatsOff[key] } }
}

/** Items that will get lessons. */
export const activeItems = (brief: PlanBrief) => [...brief.topics, ...brief.technologies].filter((item) => item.status !== 'skip')

/**
 * A rough size of the plan, so the learner sees what a correction changes before generating.
 * About 12 minutes per lesson and 6 study days a week; a deadline caps the length.
 */
export function estimatePlan(brief: PlanBrief, minutesPerDay: number) {
  const active = activeItems(brief)
  if (!active.length) return null
  const basics = active.filter((item) => item.status === 'basics').length
  const modules = Math.max(2, Math.min(8, Math.round(active.length * 0.9 + basics * 0.8)))
  const lessons = modules * 5 + basics * 3
  const days = Math.ceil(lessons * 12 / Math.max(15, minutesPerDay))
  const weeks = Math.max(1, Math.round(days / 6))
  const shortened = !!brief.deadlineWeeks && weeks > brief.deadlineWeeks
  return { modules, lessons, weeks: shortened ? brief.deadlineWeeks : weeks, shortened }
}

/** Normalize the model's reading: short unique names, valid statuses, at most a few of each. */
export function normalizeUnderstanding(raw: Partial<PlanUnderstanding> | null | undefined): PlanUnderstanding {
  const text = (value: unknown, max = 60) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const items = (list: unknown, max: number) => {
    const seen = new Set<string>()
    return (Array.isArray(list) ? list : []).flatMap((item) => {
      const name = text(item?.name, 40)
      const key = name.toLowerCase()
      if (!name || seen.has(key)) return []
      seen.add(key)
      return [{ name, status: item?.status === 'basics' ? 'basics' as const : 'refresh' as const }]
    }).slice(0, max)
  }
  return {
    level: text(raw?.level),
    goal: text(raw?.goal),
    domain: raw?.domain === 'machine-learning' ? 'machine-learning' : 'programming',
    technologies: items(raw?.technologies, 6),
    topics: items(raw?.topics, 8),
    formats: [...new Set((Array.isArray(raw?.formats) ? raw.formats : []).map((f) => text(f, 40)).filter(Boolean))].slice(0, 4),
    askDeadline: raw?.askDeadline === true,
    missing: text(raw?.missing, 240),
    ready: raw?.ready === true,
  }
}
