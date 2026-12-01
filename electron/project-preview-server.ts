import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import type { VueAsset } from '../server/vue-preview-project.ts'

const HOST = '127.0.0.1'
const POLICY = [
  "default-src 'none'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "script-src 'self'", "font-src 'self' data:", "connect-src 'self'", "base-uri 'none'",
  "form-action 'self'", "frame-ancestors 'none'",
].join('; ')

export async function servePreview() {
  const token = randomUUID()
  let host: string
  let assets = new Map<string, VueAsset>()
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Security-Policy', POLICY)
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (request.headers.host !== host || request.headers['x-thinkling-preview'] !== token) {
      response.writeHead(403).end()
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const pathname = request.url?.split('?', 1)[0]
    // Vue Router's history-mode navigation starts again from the app entry point.
    const file = assets.get(pathname) ?? (request.headers.accept?.includes('text/html') ? assets.get('/') : null)
    response.writeHead(file ? 200 : 404, { 'Content-Type': file?.mime ?? 'text/plain; charset=utf-8' })
    response.end(request.method === 'HEAD' ? undefined : file?.content ?? 'Not found')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => {
      server.removeListener('error', reject)
      host = `${HOST}:${(server.address() as AddressInfo).port}`
      resolve()
    })
  })
  return {
    origin: `http://${host}`,
    token,
    publish(files: VueAsset[]) {
      assets = new Map(files.map((file) => [file.path === 'index.html' ? '/' : `/${file.path}`, file]))
    },
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
