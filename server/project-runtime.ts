import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import tar from 'tar-stream'
import { projectSourcePath, type ProjectRecipe } from '../src/lib/project-recipe.ts'
import type { WorkspaceFile } from '../src/domain.ts'

export const PROJECT_STARTER = '/opt/thinkling-starter'

export function projectDockerfile(recipe: ProjectRecipe, common: string, environment: string) {
  const run = (...args: string[]) => `RUN ${JSON.stringify(args)}`
  if (recipe.toolchain === 'npm') return `FROM node:24-bookworm-slim
ENV CI=1
LABEL thinkling.project=${environment}
WORKDIR /opt
${run('npm', '--yes', 'create', `${recipe.initializer}@${recipe.version}`, 'thinkling-starter', '--', ...recipe.options)}
${run('npm', '--prefix', PROJECT_STARTER, 'install', '--ignore-scripts', '--no-audit', '--no-fund')}
RUN mv /opt/thinkling-starter/node_modules /node_modules
ENV PATH=/node_modules/.bin:$PATH
${common}`

  const release = recipe.version === 'latest' ? [] : [recipe.version]
  return `FROM composer:2
LABEL thinkling.project=${environment}
RUN apk add --no-cache bash curl
${run('composer', 'create-project', '--no-interaction', '--no-plugins', '--no-scripts', '--prefer-dist', recipe.initializer, PROJECT_STARTER, ...release)}
${common}
RUN mv /opt/thinkling-starter/vendor /workspace/vendor
`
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
