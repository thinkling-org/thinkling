import type { TestRun, WorkspaceFile } from '../domain.ts'
import type { BrowserCheck } from './project-checks.ts'

export interface PreviewBounds { x: number; y: number; width: number; height: number }
export interface ProjectPreview { id: string; address: string }
export interface ProjectRun { rendered: boolean; run?: TestRun }

export interface DesktopProjectPreview {
  open(workspace: string): Promise<ProjectPreview>
  resize(id: string, bounds: PreviewBounds): Promise<void>
  run(id: string, checks?: BrowserCheck[]): Promise<ProjectRun>
  verify(files: WorkspaceFile[], checks: BrowserCheck[], environment?: string): Promise<TestRun>
  devTools(id: string): Promise<void>
  close(id: string): Promise<void>
}

/** Strip Vue's reactive wrappers before sending an exercise across Electron IPC. */
export function copyBrowserChecks(checks: readonly BrowserCheck[]): BrowserCheck[] {
  return checks.map(({ name, steps }) => ({ name, steps: steps.map((step) => ({ ...step })) }))
}
