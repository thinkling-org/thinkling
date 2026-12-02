import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import tar from 'tar-stream'

export const assetMimeTypes: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', gif: 'image/gif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2',
}

export interface ProjectAsset { path: string; mime: string; content: Buffer }
export type ProjectBuild = { assets: ProjectAsset[] } | { error: string; unavailable?: boolean }

/** Read the build output in memory. Docker archive entries never become host files. */
export async function readProjectAssets(archive: NodeJS.ReadableStream, directory: string) {
  const extract = tar.extract()
  const assets = new Map<string, ProjectAsset>()
  let bytes = 0
  const limit = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length
      if (bytes > 16_000_000) done(new Error('Project build output exceeds 16 MB'))
      else done(null, chunk)
    },
  })
  extract.on('entry', (header, stream, next) => {
    stream.on('error', (error) => extract.destroy(error))
    const prefix = directory + '/'
    const name = header.name.replace(/^\.\//, '')
    const file = name.startsWith(prefix) ? name.slice(prefix.length) : ''
    const ext = file.split('.').at(-1)?.toLowerCase()
    const mime = ext && Object.hasOwn(assetMimeTypes, ext) ? assetMimeTypes[ext] : null
    const allowedPath = file.split('/').every((part) => /^[\w][\w.-]*$/.test(part))
    if (header.type === 'file' && mime && allowedPath && !assets.has(file) && assets.size < 256) {
      const chunks: Buffer[] = []
      stream.on('data', (chunk) => { if (Buffer.isBuffer(chunk)) chunks.push(chunk) })
      stream.on('end', () => {
        assets.set(file, { path: file, mime, content: Buffer.concat(chunks) })
        next()
      })
    } else {
      stream.on('end', next)
      stream.resume()
    }
  })
  await pipeline(archive, limit, extract)
  return [...assets.values()]
}
