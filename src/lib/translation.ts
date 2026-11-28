import german from '../locales/de.ts'
import spanish from '../locales/es.ts'
import french from '../locales/fr.ts'
import italian from '../locales/it.ts'
import japanese from '../locales/ja.ts'
import korean from '../locales/ko.ts'
import polish from '../locales/pl.ts'
import portuguese from '../locales/pt.ts'
import russian from '../locales/ru.ts'
import ukrainian from '../locales/uk.ts'
import chinese from '../locales/zh.ts'
import { interfaceLanguage } from './languages.ts'
import type { InterfaceLanguage } from './languages.ts'

export type MessageCatalog = Readonly<Record<string, string>>
/** Translations of English source messages, per interface language. */
export type MessageCatalogs = Partial<Record<InterfaceLanguage, MessageCatalog>>

/** The app's own catalogs: one per interface language except English, the source language. */
export const appCatalogs = {
  de: german,
  es: spanish,
  fr: french,
  it: italian,
  ja: japanese,
  ko: korean,
  pl: polish,
  pt: portuguese,
  ru: russian,
  uk: ukrainian,
  zh: chinese,
} satisfies Record<Exclude<InterfaceLanguage, 'en'>, MessageCatalog>

export function translate(locale: unknown, message: string, values: readonly unknown[] = []): string {
  return translateWith(appCatalogs, locale, message, values)
}

/** Translate using a module's own catalogs, such as a lesson block's. */
export function translateWith(catalogs: MessageCatalogs, locale: unknown, message: string, values: readonly unknown[] = []): string {
  const catalog = catalogs[interfaceLanguage(locale)]
  const text = catalog && Object.hasOwn(catalog, message)
    ? catalog[message]
    : message
  if (!values.length) return text
  return text.replace(/\{(\d+)\}/g, (match, index: string) => Number(index) < values.length ? String(values[Number(index)]) : match)
}
