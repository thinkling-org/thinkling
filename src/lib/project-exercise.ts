import type { Exercise, Runtime, WorkspaceFile } from '../domain.ts'
import { isProjectEnvironment, projectSourcePath } from './project-recipe.ts'
import { validBrowserChecks } from './project-checks.ts'
import { mergeFiles } from './workspace-files.ts'

export function usesProjectPreview(runtime?: Runtime) {
  return runtime === 'project'
}

export function usesSandbox(runtime?: Runtime) {
  return usesProjectPreview(runtime) || runtime === 'docker'
}

export function isProjectExercise(exercise: Exercise | undefined) {
  return exercise?.type === 'code'
    && (usesProjectPreview(exercise.runtime) || isProjectEnvironment(exercise.environment))
}

/** Use Chromium checks for previews and verified local tests for container projects. */
export function usesProjectChecks(exercise: Exercise) {
  if (usesProjectPreview(exercise.runtime)) return true
  return exercise.runtime === 'docker'
    && isProjectEnvironment(exercise.environment)
    && exercise.testsStatus === 'verified'
}

function sourceFiles(files: unknown, limit = 16): files is WorkspaceFile[] {
  if (!Array.isArray(files) || !files.length || files.length > limit) return false
  const paths = new Set<string>()
  return files.every((file) => {
    if (!projectSourcePath(file?.path) || typeof file.content !== 'string' || file.content.length > 64_000) return false
    const key = file.path.toLowerCase()
    if (paths.has(key)) return false
    paths.add(key)
    return true
  })
}

export function prepareProjectExercise(exercise: Exercise, starter: WorkspaceFile[], browser: boolean, sourceLimit = 16) {
  if (!sourceFiles(exercise.files, sourceLimit) || !sourceFiles(exercise.solutionFiles)
    || !exercise.files.some((file) => file.path === exercise.fileName)) return null
  if (browser ? !validBrowserChecks(exercise.browserChecks) : !sourceFiles(exercise.testFiles) || !exercise.testCommand?.trim()) return null
  const tests = browser
    ? [{ path: 'tests/browser-checks.json', content: JSON.stringify(exercise.browserChecks, null, 2) + '\n' }]
    : exercise.testFiles
  const names = new Map<string, string>()
  for (const { path } of [...starter, ...exercise.files, ...exercise.solutionFiles, ...tests]) {
    const key = path.toLowerCase()
    if (names.has(key) && names.get(key) !== path) return null
    names.set(key, path)
  }
  return { files: exercise.files, solutionFiles: exercise.solutionFiles, testFiles: tests, fileName: exercise.fileName, browserChecks: exercise.browserChecks }
}

export function repairProjectExercise(exercise: Exercise, patch: Partial<Exercise>, browser: boolean) {
  const testCommand = patch.testCommand?.trim() || exercise.testCommand
  const project = prepareProjectExercise({
    ...exercise, ...patch, files: mergeFiles(exercise.files, patch.files), testCommand,
  }, [], browser, Math.max(16, exercise.files?.length || 0))
  return project && { ...project, ...(testCommand && { testCommand }) }
}
