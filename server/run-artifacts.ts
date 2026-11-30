import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import tar from 'tar-stream'
import type { RunArtifacts } from '../src/domain.ts'

const MAX_ARCHIVE_BYTES = 48_000_000
const MAX_FIGURES = 12
const MAX_TABLES = 10

function jsonLines(data: Buffer | undefined, limit: number): Record<string, number>[] {
  const rows: Record<string, number>[] = []
  for (const line of (data?.toString('utf8') ?? '').split(/\r?\n/)) {
    if (rows.length >= limit) break
    try {
      const row: unknown = JSON.parse(line)
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue
      const numeric = Object.entries(row).filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
      if (numeric.length) rows.push(Object.fromEntries(numeric))
    } catch {
      // A timeout can leave the last row incomplete.
    }
  }
  return rows
}

/** Read the container's archive in memory. Never extract entries onto the host filesystem. */
export async function readRunArtifacts(archive: NodeJS.ReadableStream, directory: string): Promise<RunArtifacts> {
  const extract = tar.extract()
  const files = new Map<string, Buffer>()
  let bytes = 0
  const bounded = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length
      if (bytes > MAX_ARCHIVE_BYTES) done(new Error('Artifact archive exceeds its byte limit'))
      else done(null, chunk)
    },
  })

  extract.on('entry', (header, stream, next) => {
    const prefix = `${directory}/`
    const name = header.name.replace(/^\.\//, '')
    const file = name.startsWith(prefix) ? name.slice(prefix.length) : ''
    const figure = /^figures\/0[1-9]\.png$|^figures\/1[0-2]\.png$/.test(file)
    const table = /^tables\/(?:0[1-9]|10)-[\p{L}\p{N}_-]*\.csv$/u.test(file)
    const limit = figure ? 3_000_000 : table ? 200_000
      : file === 'training.jsonl' ? 1_000_000 : file === 'metrics.jsonl' ? 100_000 : 0
    if (header.type === 'file' && header.size > 0 && header.size <= limit && !files.has(file)) {
      const chunks: Buffer[] = []
      stream.on('data', (chunk) => { if (Buffer.isBuffer(chunk)) chunks.push(chunk) })
      stream.on('end', () => { files.set(file, Buffer.concat(chunks, header.size)); next() })
    } else {
      stream.on('end', next)
      stream.resume()
    }
  })

  // A partial or oversized archive can still contain earlier, complete entries.
  await pipeline(archive, bounded, extract).catch(() => {})
  const ordered = [...files.keys()].sort()
  const figures = ordered.filter((file) => file.startsWith('figures/')).slice(0, MAX_FIGURES).map((file) => ({
    name: file.slice('figures/'.length, -'.png'.length),
    src: `data:image/png;base64,${files.get(file).toString('base64')}`,
  }))
  const tables = ordered.filter((file) => file.startsWith('tables/')).slice(0, MAX_TABLES).map((file) => ({
    name: file.slice('tables/00-'.length, -'.csv'.length).replaceAll('_', ' '),
    csv: files.get(file).toString('utf8'),
  }))
  const metrics = Object.fromEntries(jsonLines(files.get('metrics.jsonl'), 100).flatMap(Object.entries))
  return { figures, tables, metrics, training: jsonLines(files.get('training.jsonl'), 5000) }
}
