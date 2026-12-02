import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import tar from 'tar-stream'
import { projectSourcePath, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import type { WorkspaceFile } from '../src/domain.ts'

export const PROJECT_STARTER = '/opt/thinkling-starter'

export interface PreviewBuild {
  command: string
  outputDirectory: string
}

interface ProjectImage {
  dockerfile: string
  starterManifest: string
  testExample: string
  preview?: PreviewBuild
  dependencyDirectory?: string
}

const run = (...args: string[]) => `RUN ${JSON.stringify(args)}`

const toolchains: Record<ProjectRecipe['toolchain'], (recipe: ProjectRecipe, common: string, environment: string) => ProjectImage> = {
  npm(recipe, common, environment) {
    return {
      starterManifest: 'package.json',
      testExample: `npm run ${recipe.buildScript}`,
      preview: { command: `npm run ${recipe.buildScript}`, outputDirectory: recipe.outputDirectory },
      dockerfile: `FROM node:24-bookworm-slim
ENV CI=1
LABEL thinkling.project=${environment}
WORKDIR /opt
${run('npm', '--yes', 'create', `${recipe.initializer}@${recipe.version}`, 'thinkling-starter', '--', ...recipe.options)}
${run('npm', '--prefix', PROJECT_STARTER, 'install', '--ignore-scripts', '--no-audit', '--no-fund')}
RUN mv /opt/thinkling-starter/node_modules /node_modules
ENV PATH=/node_modules/.bin:$PATH
${common}`,
    }
  },
  composer(recipe, common, environment) {
    const release = recipe.version === 'latest' ? [] : [recipe.version]
    return {
      starterManifest: 'composer.json',
      testExample: 'php tests/check.php',
      dependencyDirectory: 'vendor',
      dockerfile: `FROM composer:2
LABEL thinkling.project=${environment}
RUN apk add --no-cache bash curl
${run('composer', 'create-project', '--no-interaction', '--no-plugins', '--no-scripts', '--prefer-dist', recipe.initializer, PROJECT_STARTER, ...release)}
${common}
RUN mv /opt/thinkling-starter/vendor /workspace/vendor
`,
    }
  },
}

export function projectImage(recipe: ProjectRecipe, common: string, environment: string) {
  return toolchains[recipe.toolchain](recipe, common, environment)
}

/** Snapshot only the initializer's text files. Dependencies remain in Docker. */
export async function readProjectStarter(archive: NodeJS.ReadableStream): Promise<WorkspaceFile[]> {
  const extract = tar.extract()
  const files: WorkspaceFile[] = []
  const paths = new Set<string>()
  const prefix = 'thinkling-starter/'
  let bytes = 0
  const limit = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length
      if (bytes > 3_000_000) done(new Error('The project starter exceeds 3 MB.'))
      else done(null, chunk)
    },
  })
  extract.on('entry', (header, stream, next) => {
    stream.on('error', (error) => extract.destroy(error))
    const name = header.name.replace(/^\.\//, '')
    const path = name.startsWith(prefix) ? name.slice(prefix.length) : ''
    const key = path.toLowerCase()
    if (header.type !== 'file' || !path || !projectSourcePath(path) || paths.has(key)
      || (header.size ?? 0) > 500_000 || files.length >= 180) {
      stream.on('end', next)
      stream.resume()
      return
    }
    const chunks: Buffer[] = []
    stream.on('data', (chunk) => { if (Buffer.isBuffer(chunk)) chunks.push(chunk) })
    stream.on('end', () => {
      const buffer = Buffer.concat(chunks)
      if (!buffer.includes(0)) {
        const content = buffer.toString('utf8')
        if (Buffer.from(content).equals(buffer)) {
          paths.add(key)
          files.push({ path, content })
        }
      }
      next()
    })
  })
  await pipeline(archive, limit, extract)
  return files
}
