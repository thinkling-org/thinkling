import type { CachedLesson, Plan } from '../src/domain.ts'
import type { ProjectRecipe } from '../src/lib/project-recipe.ts'

// Keep the workspace key and image used by the first saved project lessons.
const legacyEnvironment = 'vue-preview'
const legacyRecipe: ProjectRecipe = {
  toolchain: 'npm', initializer: 'vite', version: 'latest',
  options: ['--template', 'vue', '--no-interactive'], buildScript: 'build', outputDirectory: 'dist',
}

export function legacyProjectEnvironments(common: string) {
  return {
    [legacyEnvironment]: {
      label: 'Vue 3 + Vite',
      image: 'codenoms/vue-preview:2',
      dockerfile: `FROM node:22-alpine
RUN apk add --no-cache bash \\
 && npm install --prefix /opt/thinkling-vue --ignore-scripts --no-audit --no-fund --save-exact vue@3.5.45 vue-router@4.6.5 pinia@3.0.4 vite@6.4.6 @vitejs/plugin-vue@5.2.4 \\
 && ln -s /opt/thinkling-vue/node_modules /node_modules
ENV PATH=/node_modules/.bin:$PATH
${common}`,
      testExample: 'npm run build',
      preview: { command: 'vite build --configLoader runner --outDir dist', outputDirectory: 'dist' },
    },
  }
}

function isLegacyPlan(plan: Plan) {
  return plan.domain !== 'machine-learning' && plan.project === undefined && (plan.framework === 'vue'
    || (plan.framework == null && /\bvue(?:\.js)?\b/i.test(`${plan.title ?? ''} ${plan.goal ?? ''}`)))
}

function isLegacyRuntime(runtime: unknown) {
  return runtime === 'vue'
}

/** Normalize snapshots from before project previews became a shared execution mode. */
export function migrateProjectState<T extends { plan?: Plan | null; lessons?: Record<string, CachedLesson> }>(state: T): T {
  if (state.plan && isLegacyPlan(state.plan)) state.plan.project = { ...legacyRecipe, options: [...legacyRecipe.options] }
  for (const lesson of Object.values(state.lessons ?? {})) {
    if (!lesson || typeof lesson !== 'object') continue
    if (isLegacyRuntime(lesson.runtime)) {
      lesson.runtime = 'project'
      lesson.projectRecipe ??= JSON.stringify(legacyRecipe)
    }
    if (!Array.isArray(lesson.exercises)) continue
    for (const exercise of lesson.exercises) {
      if (!isLegacyRuntime(exercise?.runtime)) continue
      exercise.runtime = 'project'
      exercise.environment ??= legacyEnvironment
    }
  }
  return state
}
