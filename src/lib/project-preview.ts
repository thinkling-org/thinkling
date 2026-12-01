import type { TestRun, WorkspaceFile } from '../domain.ts'
import type { VueCheck } from './vue-project.ts'

export interface PreviewBounds { x: number; y: number; width: number; height: number }
export interface ProjectPreview { id: string; address: string }
export interface ProjectRun { rendered: boolean; run?: TestRun }

export interface DesktopProjectPreview {
  open(workspace: string): Promise<ProjectPreview>
  resize(id: string, bounds: PreviewBounds): Promise<void>
  run(id: string, checks?: VueCheck[]): Promise<ProjectRun>
  verify(files: WorkspaceFile[], checks: VueCheck[]): Promise<TestRun>
  devTools(id: string): Promise<void>
  close(id: string): Promise<void>
}

/** Strip Vue's reactive wrappers before sending an exercise across Electron IPC. */
export function copyVueChecks(checks: readonly VueCheck[]): VueCheck[] {
  return checks.map(({ name, steps }) => ({ name, steps: steps.map((step) => ({ ...step })) }))
}
