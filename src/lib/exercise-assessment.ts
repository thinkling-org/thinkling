import type { Exercise, ExerciseResult, FlashcardText, Verdict } from '../domain.ts'
import { t } from './i18n.ts'

export type AssessedAnswer = Pick<ExerciseResult, 'data'> & {
  status: Verdict | 'skipped' | 'unknown'
}

interface ExerciseProgress {
  exerciseXp?: number
  answer?: { score: number; weakSpot?: string }
  flashcard?: FlashcardText & { source: string }
  codeVerdict?: Verdict
}

const CHECK_XP: Record<Verdict, number> = { correct: 10, almost: 5, wrong: 0 }
const CODE_CHECK_XP: Record<Verdict, number> = { correct: 20, almost: 10, wrong: 3 }
const CODE_REVISION_XP = 5

/** Decide what an answer contributes to learning progress. Feedback is available even without credit. */
export function exerciseProgress(
  exercise: Exercise,
  result: AssessedAnswer,
  { historyScore, lessonTitle, previousCodeVerdict }: { historyScore: number; lessonTitle?: string; previousCodeVerdict?: Verdict },
): ExerciseProgress {
  if (exercise.type === 'learn' || exercise.stage === 'practice' || exercise.stage === 'challenge') return {}

  const { status, data } = result
  if (status === 'skipped') {
    return exercise.warmup || previousCodeVerdict ? {} : { answer: { score: 0 } }
  }
  if (status === 'unknown') {
    return {
      answer: { score: 0 },
      flashcard: {
        front: exercise.prompt,
        back: exercise.referenceAnswer,
        source: t('“I don\'t know” in lesson: {0}', [lessonTitle]),
      },
    }
  }

  if (exercise.type === 'code') {
    if (previousCodeVerdict) {
      const improvedToCorrect = status === 'correct' && previousCodeVerdict !== 'correct'
      return {
        exerciseXp: improvedToCorrect ? CODE_REVISION_XP : 0,
        codeVerdict: improvedToCorrect ? 'correct' : previousCodeVerdict,
      }
    }
    return {
      exerciseXp: CODE_CHECK_XP[status],
      answer: { score: historyScore, weakSpot: data?.weakSpot },
      flashcard: fromGrade(data?.flashcard, t('from exercise: {0}', [exercise.title])),
      codeVerdict: status,
    }
  }

  if (exercise.type === 'open') {
    return {
      exerciseXp: Math.max(1, data?.score || 0),
      answer: { score: historyScore, weakSpot: data?.weakSpot },
      flashcard: fromGrade(data?.flashcard, t('from a mistake in lesson: {0}', [lessonTitle])),
    }
  }

  if (exercise.type === 'choice' && exercise.warmup) {
    return { exerciseXp: status === 'correct' ? 5 : 2 }
  }

  return {
    exerciseXp: CHECK_XP[status],
    answer: { score: historyScore },
    flashcard: status === 'correct' ? undefined : mistakeFlashcard(exercise, lessonTitle),
  }
}

function fromGrade(card: FlashcardText | undefined, source: string) {
  if (card?.front) return { ...card, source }
}

function mistakeFlashcard(exercise: Exercise, lessonTitle: string | undefined) {
  const source = t('mistake from lesson: {0}', [lessonTitle])
  if (exercise.type === 'interactive') {
    return { front: exercise.prompt, back: exercise.explanation || '', source }
  }

  const codeBlock = exercise.code ? `\n\n\`\`\`${exercise.codeLanguage || ''}\n${exercise.code}\n\`\`\`` : ''
  return {
    front: exercise.prompt + codeBlock,
    back: `**${exercise.options[exercise.correctIndex]}**\n\n${exercise.explanation}`,
    source,
  }
}

export function summarizeExerciseAssessment(exercises: Exercise[], results: Record<string, ExerciseResult>) {
  let graded = 0
  let correct = 0
  const mastery = { independent: 0, assisted: 0, total: 0 }

  for (const exercise of exercises) {
    const result = results[exercise.id]
    if (result?.unavailable) continue

    const isKnowledgeCheck = exercise.stage === 'check'
    const isLegacyCheck = !exercise.stage && exercise.type !== 'learn' && !exercise.warmup
    if (!isKnowledgeCheck && !isLegacyCheck) continue

    graded++
    if (isKnowledgeCheck) mastery.total++
    if (result?.status !== 'correct') continue

    correct++
    if (isKnowledgeCheck) {
      if (result.assisted) mastery.assisted++
      else mastery.independent++
    }
  }

  return { accuracy: graded ? Math.round((correct / graded) * 100) : 100, mastery }
}
