import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { INTERFACE_LANGUAGES } from '../../src/lib/languages.ts'
import { appCatalogs } from '../../src/lib/translation.ts'

const ROOT = path.resolve(import.meta.dirname, '../..')
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)])
// Blocks have their own catalogs, checked in blocks.test.ts.
const appSources = ['src', 'server', 'electron'].flatMap((dir) => walk(path.join(ROOT, dir)))
  .filter((file) => /\.(vue|ts|cts)$/.test(file))
  .filter((file) => !file.includes(`${path.sep}blocks${path.sep}`) && !file.includes(`${path.sep}locales${path.sep}`))

const unquote = (single: string | undefined, double: string | undefined) => single !== undefined
  ? JSON.parse(`"${single.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`)
  : JSON.parse(`"${double}"`)
const usedMessages = [...new Set(appSources.flatMap((file) => [...fs.readFileSync(file, 'utf8')
  .matchAll(/(?<![\w.])t\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)]
  .map((match) => unquote(match[1], match[2]) as string)))]
const placeholders = (text: string) => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort()

const translated = INTERFACE_LANGUAGES.map(({ value }) => value).filter((value) => value !== 'en')
const catalogs = Object.entries(appCatalogs)

describe('interface translations', () => {
  it('has a catalog for every interface language except English', () => {
    expect(Object.keys(appCatalogs).sort()).toEqual([...translated].sort())
  })

  it('finds the messages the app translates', () => {
    expect(usedMessages).toContain('Restore starter files')
    expect(usedMessages).toContain('\r\n\u001b[90m[session ended — click “Reconnect”]\u001b[0m\r\n')
  })

  it.each(catalogs)('%s translates every message the app uses', (_, catalog) => {
    expect(usedMessages.filter((message) => !Object.hasOwn(catalog, message))).toEqual([])
  })

  it.each(catalogs)('%s has the same messages as the Polish catalog', (_, catalog) => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(appCatalogs.pl).sort())
  })

  it.each(catalogs)('%s keeps the placeholders of every message', (_, catalog) => {
    const broken = Object.entries(catalog)
      .filter(([message, text]) => placeholders(message).join() !== placeholders(text).join())
      .map(([message]) => message)
    expect(broken).toEqual([])
  })

  it.each(catalogs)('%s leaves no message empty', (_, catalog) => {
    expect(Object.entries(catalog).filter(([, text]) => !text.trim()).map(([message]) => message)).toEqual([])
  })
})
