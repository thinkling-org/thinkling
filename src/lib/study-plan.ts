import type { CachedLesson, Plan, PlanDescription } from '../domain.ts'
import { lessonId } from './generated-lesson.ts'
import { projectT } from './project-i18n.ts'
import { projectRecipe } from './project-recipe.ts'

export type GeneratedPlan = Omit<PlanDescription, 'project'> & {
  project?: PlanDescription['project'] | { toolchain: 'none' }
}

interface PlanRevision {
  plan: Plan
  lessons: Record<string, CachedLesson>
  weakSpots: string[]
}

export function prepareStudyPlan(description: GeneratedPlan, revision?: PlanRevision) {
  const { project: requestedProject, ...content } = description
  const project = projectRecipe(requestedProject)
  if (requestedProject && requestedProject.toolchain !== 'none' && !project) {
    throw new Error(projectT('The project setup is invalid.'))
  }

  const completedLessons = new Set<string>()
  for (const module of revision?.plan.modules ?? []) {
    for (const lesson of module.lessons) {
      if (lesson.status === 'done') completedLessons.add(`${module.title}::${lesson.title}`)
    }
  }

  const plan: Plan = {
    ...content,
    ...(requestedProject !== undefined && { project }),
    createdAt: revision?.plan.createdAt || Date.now(),
    modules: content.modules.map((module, moduleIndex) => ({
      ...module,
      id: `m${moduleIndex}`,
      lessons: module.lessons.map((lesson, lessonIndex) => ({
        ...lesson,
        id: lessonId(moduleIndex, lessonIndex, module.title, lesson.title),
        status: completedLessons.has(`${module.title}::${lesson.title}`) ? 'done' : 'locked',
      })),
    })),
  }
  updateLessonAvailability(plan)

  const weakSpots = content.weakSpots ?? []
  if (!revision) return { plan, lessons: {}, weakSpots: [...weakSpots] }

  const currentLessonIds = new Set(plan.modules.flatMap(({ lessons }) => lessons.map(({ id }) => id)))
  const lessons = Object.fromEntries(Object.entries(revision.lessons).filter(([id]) => currentLessonIds.has(id)))
  return { plan, lessons, weakSpots: [...new Set([...weakSpots, ...revision.weakSpots])].slice(0, 8) }
}

/** Mark the first unfinished lesson as current and subsequent lessons as locked. */
export function updateLessonAvailability(plan: Plan) {
  let hasCurrentLesson = false
  for (const module of plan.modules) {
    for (const lesson of module.lessons) {
      if (lesson.status === 'done') continue
      lesson.status = hasCurrentLesson ? 'locked' : 'current'
      hasCurrentLesson = true
    }
  }
}
