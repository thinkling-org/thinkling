import { stampBlockVersion } from '../blocks/catalog.ts'
import { installedPlugins } from '../blocks/installed.ts'
import type { Exercise, LessonContent, LessonKind, Runtime } from '../domain.ts'
import { t } from './i18n.ts'
import { LESSON_FORMAT, validateLessonFlow } from './lesson-flow.ts'
import { prepareProjectExercise, usesProjectPreview } from './project-exercise.ts'
import { projectT } from './project-i18n.ts'
import type { PreparedProject } from './project-recipe.ts'

function hash(value: string) {
  let hash = 0
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0
  return (hash >>> 0).toString(36).slice(0, 5)
}

export function lessonId(moduleIndex: number, lessonIndex: number, moduleTitle: string, lessonTitle: string) {
  return `m${moduleIndex}-l${lessonIndex}-${hash(moduleTitle + lessonTitle)}`
}

interface LessonContext {
  id: string
  kind: LessonKind
  language: string
  runtime: Runtime
  environment: string
  project?: PreparedProject
}

/** Turn the model's cards into a lesson the editor and assessment code can use. */
export async function prepareLessonContent(data: LessonContent, context: LessonContext): Promise<LessonContent> {
  const { id, kind, language, runtime, environment, project } = context
  const exercises = (data.exercises || [])
    .filter((exercise) => exercise && exercise.type)
    .map((exercise, index): Exercise => {
      const card = {
        ...exercise,
        ...(exercise.visualization && { visualization: stampBlockVersion(exercise.visualization, installedPlugins) }),
        ...(exercise.interaction && { interaction: stampBlockVersion(exercise.interaction, installedPlugins) }),
        id: `${id}-v${LESSON_FORMAT}-e${index}`,
      }
      if (exercise.type !== 'code') return card
      if (project) {
        const files = prepareProjectExercise(exercise, project.files, usesProjectPreview(runtime))
        if (!files) throw new Error(projectT('The generated project is incomplete.'))
        return {
          ...card, ...files, runtime, environment: project.environment,
          codeLanguage: exercise.codeLanguage || language,
          id: `${id}-${project.environment}-${hash(JSON.stringify(exercise.files))}-e${index}`,
        }
      }
      if (runtime !== 'docker' || !exercise.testCommand || !exercise.files?.length) {
        return { ...card, runtime: runtime === 'docker' ? 'review' : runtime }
      }
      const codeLanguage = String(language).toLowerCase()
      return { ...card, runtime, codeLanguage, ...(environment !== codeLanguage && { environment }) }
    })

  if (!exercises.length) throw new Error(t('The model returned an empty lesson'))
  if (project && !exercises.some((exercise) => exercise.type === 'code' && exercise.stage === 'check')) {
    throw new Error(projectT('The generated lesson is missing a project exercise.'))
  }
  validateLessonFlow(kind, data.intro, exercises, { project: !!project })
  if (exercises.some((exercise) => exercise.type === 'interactive')) {
    // Load the block views only when the lesson needs them.
    const { readInteraction } = await import('../blocks/registry.ts')
    if (exercises.some((exercise) => exercise.type === 'interactive' && !readInteraction(exercise))) {
      throw new Error(t('The model returned an interactive exercise that cannot be checked.'))
    }
  }
  return { intro: data.intro, exercises, flashcards: data.flashcards || [] }
}
