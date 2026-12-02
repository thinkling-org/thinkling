import type { Exercise, Runtime, WorkspaceFile } from '../domain.ts'
import { projectSourcePath } from './project-recipe.ts'
import { validBrowserChecks } from './project-checks.ts'

export const PROJECT_LESSON_CARDS = { min: 4, max: 7, minPractice: 2 }

export function usesProjectPreview(runtime?: Runtime) {
  return runtime === 'project' || runtime === 'vue'
}

function sourceFiles(files: unknown): files is WorkspaceFile[] {
  if (!Array.isArray(files) || !files.length || files.length > 16) return false
  const paths = new Set<string>()
  return files.every((file) => {
    if (!projectSourcePath(file?.path) || typeof file.content !== 'string' || file.content.length > 64_000) return false
    const key = file.path.toLowerCase()
    if (paths.has(key)) return false
    paths.add(key)
    return true
  })
}

export function prepareProjectExercise(exercise: Exercise, starter: WorkspaceFile[], browser: boolean) {
  if (!sourceFiles(exercise.files) || !sourceFiles(exercise.solutionFiles)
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
