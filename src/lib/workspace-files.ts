import type { Exercise, WorkspaceFile } from '../domain.ts'

/** Merge file layers by path, with later layers taking precedence. */
export function mergeFiles(base: readonly WorkspaceFile[] | undefined, ...overlays: (readonly WorkspaceFile[] | undefined)[]): WorkspaceFile[] {
  const files = new Map((base ?? []).map((file) => [file.path, file]))
  for (const overlay of overlays) {
    for (const file of overlay ?? []) files.set(file.path, file)
  }
  return [...files.values()]
}

type WorkspaceFiles = Pick<Exercise, 'files' | 'solutionFiles' | 'testFiles'>

function inputPathKey(path: string) {
  // Generated workspaces can be mounted on a case-insensitive host.
  const segments: string[] = []
  for (const segment of path.toLowerCase().split(/[/\\]/)) {
    if (segment === '..') segments.pop()
    else if (segment && segment !== '.') segments.push(segment)
  }
  return segments.join('/')
}

/** Attach shared inputs to the starter while keeping the other layers from replacing them. */
export function withWorkspaceInputs({ files, solutionFiles, testFiles }: WorkspaceFiles, inputs: readonly WorkspaceFile[]) {
  if (!inputs.length) return { files, solutionFiles, testFiles }
  const paths = new Set(inputs.map(({ path }) => inputPathKey(path)))
  const withoutInputs = (files?: WorkspaceFile[]) => files?.filter(({ path }) => !paths.has(inputPathKey(path)))
  return {
    files: mergeFiles(withoutInputs(files), inputs),
    solutionFiles: withoutInputs(solutionFiles),
    testFiles: withoutInputs(testFiles),
  }
}
