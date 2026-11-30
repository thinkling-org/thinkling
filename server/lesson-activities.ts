import { exerciseBlocks } from '../src/blocks/catalog.ts'
import type { BlockSpec } from '../src/blocks/schema.ts'
import type { Exercise, LessonActivity, LessonContent, LessonDescription, Runtime } from '../src/domain.ts'
import { MAX_CSV_PREVIEW_SIZE, parseCsv } from '../src/lib/csv.ts'
import { withWorkspaceInputs } from '../src/lib/workspace-files.ts'
import { t } from './locale.ts'

export const ACTIVITY_TYPES = ['standard', 'interactive', 'dataset'] satisfies LessonActivity[]
export const DATASET_FILE = 'dataset.csv'
const MAX_DATASET_ROWS = 60

export function plannedActivity(lesson: LessonDescription, runtime: Runtime | undefined, blocks: readonly BlockSpec[]) {
  const supportsFiles = runtime === 'docker' || runtime === 'review'
  if (lesson.activity === 'dataset' && supportsFiles && ['code', 'mixed', 'test'].includes(lesson.kind)) return 'dataset'
  // Older plans already select blocks. An explicit selection of a gradable block gives learners a task to perform.
  const useBlock = lesson.activity === 'interactive' || (lesson.activity === undefined && !!lesson.blocks?.length)
  if (useBlock && exerciseBlocks(blocks).length) return 'interactive'
  return 'standard'
}

interface LessonWithActivity extends LessonContent {
  activityCard?: Exercise
  datasetCsv?: string
  exercises: (Exercise & { usesDataset?: boolean })[]
}

export function includePlannedActivity(
  raw: unknown,
  { activity, blocks, assessment, runtime }: {
    activity: Exclude<LessonActivity, 'standard'>
    blocks: readonly BlockSpec[]
    assessment: boolean
    runtime?: Runtime
  },
): LessonContent {
  const { activityCard, datasetCsv, ...lesson } = (raw ?? {}) as LessonWithActivity
  const stage = assessment ? 'check' : 'practice'
  const exercises = lesson.exercises ?? []
  const missing = () => new Error(t('The model did not produce the activity chosen for this lesson.'))

  if (activity === 'interactive') {
    if (activityCard?.type !== 'interactive' || activityCard.stage !== stage
      || !exerciseBlocks(blocks).some((block) => block.id === activityCard.interaction?.type)) throw missing()
    const insertAt = assessment ? 0 : exercises.findIndex((card) => card.stage !== 'learn')
    const index = insertAt < 0 ? exercises.length : insertAt
    return { ...lesson, exercises: [...exercises.slice(0, index), activityCard, ...exercises.slice(index)] }
  }

  if (typeof datasetCsv !== 'string' || datasetCsv.length > MAX_CSV_PREVIEW_SIZE) throw missing()
  const csv = parseCsv(datasetCsv, MAX_DATASET_ROWS)
  if (csv.hasMoreRows || csv.columnCount === 0 || csv.rows.length < 2) throw missing()

  const usesDataset = (exercise: (typeof exercises)[number]) => exercise.type === 'code' && exercise.usesDataset === true
  if (!exercises.some((exercise) => exercise.stage === stage && usesDataset(exercise))) throw missing()

  const input = { path: DATASET_FILE, content: datasetCsv }
  const cards = exercises.map(({ usesDataset: attach, ...exercise }) => {
    if (exercise.type !== 'code' || attach !== true) return exercise
    if (!hasReferenceSolution(exercise, runtime)) throw missing()
    return {
      ...exercise,
      datasetFile: DATASET_FILE,
      ...withWorkspaceInputs(exercise, [input]),
    }
  })
  return { ...lesson, exercises: cards }
}

function hasReferenceSolution(exercise: Exercise, runtime?: Runtime) {
  if (runtime !== 'docker') return !!exercise.solution?.trim()
  const starter = exercise.files?.find(({ path }) => path === exercise.fileName)
  const replacement = exercise.solutionFiles?.find(({ path }) => path === exercise.fileName)
  return !!exercise.testCommand?.trim() && !!exercise.testFiles?.length
    && !!starter?.content.trim() && !!(replacement ?? starter)?.content.trim()
}
