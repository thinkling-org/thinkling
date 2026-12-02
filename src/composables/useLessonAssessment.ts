import type { Ref } from 'vue'
import type { CodeIssue, CodeReview, Exercise, ExerciseResult, Grade, TestRun, Verdict, WorkspaceFile } from '../domain.ts'

import { t } from '../lib/i18n.ts'
import { computed, reactive, shallowRef, watch } from 'vue'
import { useApp } from '../stores/app.ts'
import { ai } from '../lib/api.ts'
import { exerciseProgress, summarizeExerciseAssessment, type AssessedAnswer } from '../lib/exercise-assessment.ts'
import { allTestsPassed } from '../lib/runner.ts'
import { projectT } from '../lib/project-i18n.ts'
import { usesProjectChecks } from '../lib/project-exercise.ts'
import { gradeInteraction } from '../blocks/registry.ts'
import type { GradeResult } from '../blocks/types.ts'
import { play, prepareSfx } from '../lib/sfx.ts'

interface ExerciseEditor {
  ready: boolean
  runnable: boolean
  runAll(): Promise<TestRun> | undefined
  getFiles(): Promise<WorkspaceFile[]>
  showReview(): void
}

function testFeedback(run: TestRun, score?: number): AssessedAnswer {
  const passed = allTestsPassed(run)
  const summary = passed
    ? t('This part works. Try a similar task next.')
    : t('Check the failing test and change one thing. You can use a hint and try again.')

  const data: AssessedAnswer['data'] = { passed, summary }
  if (score !== undefined) data.score = Math.round(score * 10)
  return { status: passed ? 'correct' : 'wrong', data }
}

export function useLessonAssessment({ currentExercise, title, editor, onFeedback, isAssisted = () => false, onSolution = () => {} }: {
  currentExercise: Readonly<Ref<Exercise | undefined>>
  title: () => string | undefined
  editor: Readonly<Ref<ExerciseEditor | null>>
  onFeedback: (selector: string) => void
  isAssisted?: (id: string) => boolean
  onSolution?: (id: string) => void
}) {
  const app = useApp()
  // Interactive exercises store whatever their block reports (e.g. an order or a number).
  const answers = reactive<Record<string, unknown>>({})
  const results = reactive<Record<string, ExerciseResult>>({})
  const issues = reactive<Record<string, CodeIssue[]>>({})
  const recordedCodeVerdicts = new Map<string, Verdict>()
  const busy = shallowRef(false)
  const xp = shallowRef(0)
  const result = computed(() => currentExercise.value ? results[currentExercise.value.id] : null)
  const answeredCount = computed(() => Object.keys(results).length)

  function initialize(exercises: Exercise[]) {
    for (const exercise of exercises) {
      if (answers[exercise.id] !== undefined) continue
      if (exercise.type === 'choice' || exercise.type === 'interactive') {
        answers[exercise.id] = null
      } else if (exercise.type === 'code') {
        answers[exercise.id] = exercise.starterCode || ''
        issues[exercise.id] = []
      } else {
        answers[exercise.id] = ''
      }
    }
  }

  const canCheck = computed(() => {
    const exercise = currentExercise.value
    if (!exercise || busy.value) return false
    if (result.value && !result.value.retry) return false
    if (exercise.type === 'code') return editor.value?.ready === true
    const answer = answers[exercise.id]
    if (exercise.type === 'choice' || exercise.type === 'interactive') return answer != null
    if (exercise.type === 'open') return String(answer || '').trim().length >= 3
    return true
  })

  async function check() {
    if (!canCheck.value) return
    prepareSfx()
    const exercise = currentExercise.value
    if (exercise.type === 'choice') return checkChoice(exercise)
    if (exercise.type === 'open') return checkOpen(exercise)
    if (exercise.type === 'code') return checkCode(exercise)
    if (exercise.type === 'interactive') return checkInteractive(exercise)
  }

  function recordAssessment(exercise: Exercise, assessment: AssessedAnswer, historyScore: number, assisted?: boolean) {
    results[exercise.id] = assisted === undefined ? assessment : { ...assessment, assisted }

    const previousCodeVerdict = recordedCodeVerdicts.get(exercise.id)
    const progress = exerciseProgress(exercise, assessment, { historyScore, lessonTitle: title(), previousCodeVerdict })
    if (progress.answer) app.recordAnswer(progress.answer)
    xp.value += progress.exerciseXp ?? 0
    if (progress.flashcard) app.addFlashcards([progress.flashcard], progress.flashcard.source)
    if (progress.codeVerdict) recordedCodeVerdicts.set(exercise.id, progress.codeVerdict)
  }

  /** The block grades the answer locally and deterministically; no AI call. */
  function checkInteractive(exercise: Exercise) {
    let grade: GradeResult
    try {
      grade = gradeInteraction(exercise, answers[exercise.id])
    } catch (err) {
      results[exercise.id] = { status: 'error', error: err.message }
      return
    }
    recordAssessment(exercise, {
      status: grade.verdict,
      data: { score: Math.round(grade.score * 10), summary: grade.feedback, feedback: grade.feedback },
    }, grade.score, isAssisted(exercise.id))
    onFeedback('.explain')
  }

  /** An interactive exercise whose extension is missing or off: move on without affecting the score. */
  function skipUnavailable() {
    const exercise = currentExercise.value
    if (!exercise || result.value) return
    results[exercise.id] = { status: 'skipped', unavailable: true }
  }

  function checkChoice(exercise: Exercise) {
    const correct = answers[exercise.id] === exercise.correctIndex
    recordAssessment(exercise, { status: correct ? 'correct' : 'wrong' }, correct ? 1 : 0, isAssisted(exercise.id))
    onFeedback('.explain')
  }

  function revealSolution() {
    const exercise = currentExercise.value
    if (!exercise || busy.value || exercise.stage !== 'practice') return
    onSolution(exercise.id)
    results[exercise.id] = { status: 'practice', assisted: true, solutionRevealed: true }
    onFeedback('.explain')
  }

  async function gradeAsync(exercise: Exercise, grade: (assisted: boolean) => Promise<void>) {
    busy.value = true
    const assisted = isAssisted(exercise.id)
    try {
      await grade(assisted)
    } catch (err) {
      results[exercise.id] = { status: 'error', error: err.message }
    } finally {
      busy.value = false
    }
  }

  function checkOpen(exercise: Exercise) {
    return gradeAsync(exercise, async (assisted) => {
      const data = await ai<Grade>('gradeOpen', { exercise, answer: answers[exercise.id], level: app.plan?.level })
      const status = data.verdict || (data.score >= 8 ? 'correct' : data.score >= 5 ? 'almost' : 'wrong')
      recordAssessment(exercise, { status, data }, (data.score || 0) / 10, assisted)
    })
  }

  function checkCode(exercise: Exercise) {
    return gradeAsync(exercise, async (assisted) => {
      const run = editor.value?.runnable ? await editor.value.runAll() : null
      if (usesProjectChecks(exercise)) {
        if (!run || run.exitCode === -1) throw new Error(run?.compileError || projectT('Project checks are unavailable.'))
        const total = Math.max(exercise.browserChecks?.length || 0, exercise.testsTotal || 0, run.results.length, 1)
        const score = run.results.filter(({ ok }) => ok).length / total
        recordAssessment(exercise, testFeedback(run, score), score, assisted)
        return
      }

      if (exercise.stage === 'practice' && run && exercise.testsStatus === 'verified') {
        recordAssessment(exercise, testFeedback(run), 0, assisted)
        return
      }

      editor.value?.showReview()
      const payload: { exercise: Exercise; testResults: TestRun | null; level?: string; files?: WorkspaceFile[]; code?: string | number | null } = { exercise, testResults: run, level: app.plan?.level }
      if (exercise.runtime === 'docker') payload.files = await editor.value.getFiles()
      else payload.code = answers[exercise.id] as string
      const data = await ai<CodeReview>('reviewCode', payload)
      // Use the model’s review when tests have not been verified.
      const testsOk = !run || allTestsPassed(run) || exercise.testsStatus === 'unverified'
      const status = data.passed && testsOk ? 'correct' : data.score >= 5 ? 'almost' : 'wrong'
      recordAssessment(exercise, { status, data }, (data.score || 0) / 10, assisted)
      issues[exercise.id] = data.issues || []
    })
  }

  function retryExercise() {
    if (!result.value || busy.value) return
    if (result.value.status === 'error' || currentExercise.value.stage === 'practice') delete results[currentExercise.value.id]
    else result.value.retry = true
  }

  const codeRetrying = computed(() => currentExercise.value?.type === 'code' && result.value?.retry)

  watch(
    () => [currentExercise.value?.id, result.value?.status],
    ([id, status], [previousId, previousStatus]) => {
      if (!status || id !== previousId || status === previousStatus) return
      if (status === 'correct') play('correct')
      else if (status === 'almost') play('almost')
      else if (status === 'wrong') play(currentExercise.value?.warmup || currentExercise.value?.stage === 'practice' ? 'almost' : 'wrong')
      else if (status === 'unknown') play('pop', 0.8)
    },
  )
  watch(
    () => (currentExercise.value?.type === 'choice' ? answers[currentExercise.value.id] : undefined),
    (v, old) => {
      if (v !== undefined && v !== null && v !== old && !result.value) play('tick')
    },
  )

  function skipExercise() {
    const exercise = currentExercise.value
    if (!exercise || busy.value || result.value) return
    if (exercise.stage === 'practice') return revealSolution()
    recordAssessment(exercise, { status: 'skipped' }, 0)
  }

  /** Show the reference answer and add a flashcard when the learner skips an open question. */
  function dontKnow() {
    const exercise = currentExercise.value
    if (!exercise || busy.value || result.value) return
    if (exercise.stage === 'practice') return revealSolution()
    onSolution(exercise.id)
    recordAssessment(exercise, { status: 'unknown' }, 0)
    onFeedback('.feedback')
  }

  function reset(exercises: Exercise[]) {
    xp.value = 0
    recordedCodeVerdicts.clear()
    for (const state of [answers, results, issues]) {
      for (const key of Object.keys(state)) delete state[key]
    }
    initialize(exercises)
  }

  function summaryFor(exercises: Exercise[]) {
    return summarizeExerciseAssessment(exercises, results)
  }

  return {
    answers, issues, result, answeredCount, busy, xp, canCheck, codeRetrying,
    initialize, reset, summaryFor, check, retryExercise, skipExercise, skipUnavailable, dontKnow, revealSolution,
  }
}
