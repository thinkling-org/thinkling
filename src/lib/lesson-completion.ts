import type { LessonStatus } from '../domain.ts'

export const FIRST_COMPLETION_BONUS_XP = 20
export const REPLAY_BONUS_XP = 5

interface LessonCompletion {
  isFirstCompletion: boolean
  exerciseXp: number
  completionBonusXp: number
  totalXp: number
}

export function calculateLessonCompletion(previousStatus: LessonStatus, exerciseXp: number): LessonCompletion {
  const isFirstCompletion = previousStatus !== 'done'
  const completionBonusXp = isFirstCompletion ? FIRST_COMPLETION_BONUS_XP : REPLAY_BONUS_XP

  return {
    isFirstCompletion,
    exerciseXp,
    completionBonusXp,
    totalXp: exerciseXp + completionBonusXp,
  }
}
