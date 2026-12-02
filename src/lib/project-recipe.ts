import type { Runtime, WorkspaceFile } from '../domain.ts'

export const PROJECT_TOOLCHAINS = ['npm', 'composer'] as const

export interface ProjectRecipe {
  toolchain: typeof PROJECT_TOOLCHAINS[number]
  initializer: string
  version: string
  options: string[]
  buildScript: string
  outputDirectory: string
}

export interface PreparedProject {
  environment: string
  files: WorkspaceFile[]
}

export function projectRuntime(recipe: ProjectRecipe): Runtime {
  return recipe.buildScript ? 'project' : 'docker'
}

const npmInitializer = /^(?:@[a-z\d][a-z\d._-]*\/)?[a-z\d][a-z\d._-]*$/
const composerPackage = /^[a-z\d][a-z\d._-]*\/[a-z\d][a-z\d._-]*$/
const version = /^(?:latest|\d+(?:\.\d+){0,2}(?:-[a-z\d][a-z\d.-]*)?)$/
const option = /^(?:--[a-z][a-z\d-]*(?:=[a-z\d][a-z\d._-]*)?|[a-z\d][a-z\d._-]*)$/i
const relativeDirectory = /^(?:[\w][\w.-]*|\.[\w][\w.-]*)(?:\/[\w][\w.-]*)*$/

export function projectRecipe(value: unknown): ProjectRecipe | null {
  if (!value || typeof value !== 'object') return null
  const { toolchain, initializer, version: release, options, buildScript, outputDirectory } = value as Partial<ProjectRecipe>
  if (toolchain !== 'npm' && toolchain !== 'composer') return null
  if (typeof initializer !== 'string' || initializer.length > 120
    || !(toolchain === 'npm' ? npmInitializer : composerPackage).test(initializer)) return null
  if (typeof release !== 'string' || release.length > 40 || !version.test(release)) return null
  if (!Array.isArray(options) || options.length > 8 || options.some((arg) => typeof arg !== 'string' || arg.length > 80 || !option.test(arg))) return null
  if (toolchain === 'npm') {
    if (typeof buildScript !== 'string' || !/^[a-z][a-z\d:-]{0,49}$/i.test(buildScript)
      || typeof outputDirectory !== 'string' || outputDirectory.length > 100 || !relativeDirectory.test(outputDirectory)) return null
  } else if (options.length || buildScript !== '' || outputDirectory !== '') return null
  return { toolchain, initializer, version: release, options: [...options], buildScript, outputDirectory }
}

export function isProjectEnvironment(environment: unknown): environment is string {
  return typeof environment === 'string' && /^project-[a-f\d]{32}$/.test(environment)
}

export function projectSourcePath(file: string) {
  return typeof file === 'string' && file.length <= 240
    && file.split('/').every((part) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..'
      && !['node_modules', 'vendor', '.git', '__proto__', 'constructor', 'prototype'].includes(part.toLowerCase()))
}
