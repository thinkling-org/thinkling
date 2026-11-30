// Claude reads the plan description when the learner asks for it (Start screen).
// Never automatic: each reading is a model call. Editing the description marks the reading stale.
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { ai } from '../lib/api.ts'
import { normalizeUnderstanding } from '../lib/plan-brief.ts'
import type { LearningStyle, PlanUnderstanding } from '../domain.ts'

export type UnderstandingStatus = 'idle' | 'running' | 'done' | 'error'
export const MIN_DESCRIPTION = 20

interface Input {
  description: string
  minutesPerDay: number
  style: LearningStyle
}

export function usePlanUnderstanding(input: () => Input) {
  const status = shallowRef<UnderstandingStatus>('idle')
  const result = shallowRef<PlanUnderstanding | null>(null)
  const error = shallowRef('')
  /** The description the current result belongs to. */
  const analyzed = shallowRef('')
  let controller: AbortController | null = null

  const text = () => input().description.trim()
  /** The learner edited the description after the reading. */
  const stale = computed(() => !!result.value && analyzed.value !== text())
  const canCheck = computed(() => text().length >= MIN_DESCRIPTION && status.value !== 'running')

  function cancel() {
    controller?.abort()
    controller = null
  }

  async function analyze() {
    const description = text()
    if (description.length < MIN_DESCRIPTION) return
    cancel()
    const mine = new AbortController()
    controller = mine
    status.value = 'running'
    error.value = ''
    try {
      const { minutesPerDay, style } = input()
      // A quick read: low effort keeps it short; the plan itself uses the learner's settings.
      const raw = await ai<PlanUnderstanding>('understand', { description, minutesPerDay, style, effort: 'low' }, { signal: mine.signal })
      if (controller !== mine) return
      result.value = normalizeUnderstanding(raw)
      analyzed.value = description
      status.value = 'done'
    } catch (err) {
      if (controller !== mine || mine.signal.aborted) return
      error.value = err instanceof Error ? err.message : String(err)
      status.value = 'error'
    } finally {
      if (controller === mine) controller = null
    }
  }

  // Clearing the description clears the reading; other edits only make it stale.
  watch(text, (description) => {
    if (description) return
    cancel()
    result.value = null
    analyzed.value = ''
    status.value = 'idle'
  })

  onScopeDispose(cancel)

  return { status, result, error, stale, canCheck, analyze }
}
