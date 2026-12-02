import fs from 'node:fs'
import { randomUUID } from 'node:crypto'

/** Publish a complete file while leaving the previous version in place on failure. */
export function replaceFileAtomically(file: string, content: string) {
  const pending = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(pending, content, { flag: 'wx' })
    fs.renameSync(pending, file)
  } catch (error) {
    try { fs.rmSync(pending, { force: true }) } catch { /* Preserve the original failure. */ }
    throw error
  }
}
