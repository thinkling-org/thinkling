export const DEFAULT_LOCALE = 'en'
/** Languages the interface is translated into, labelled in their own language. */
export const INTERFACE_LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'de', label: 'Deutsch' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'it', label: 'Italiano' },
  { value: 'pl', label: 'Polski' },
  { value: 'pt', label: 'Português' },
  { value: 'ru', label: 'Русский' },
  { value: 'uk', label: 'Українська' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'zh', label: '中文' },
] as const

export type InterfaceLanguage = (typeof INTERFACE_LANGUAGES)[number]['value']

export function normalizeLocale(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 70) return null
  try {
    const { baseName } = new Intl.Locale(value)
    return /^und(?:-|$)/.test(baseName) ? null : baseName
  } catch {
    return null
  }
}

export function preferredLocale(languages: readonly string[] = []): string {
  for (const value of languages) {
    const locale = normalizeLocale(value)
    if (locale) return locale
  }
  return DEFAULT_LOCALE
}

export function interfaceLanguage(locale: unknown): InterfaceLanguage {
  const base = typeof locale === 'string' ? locale.split('-')[0].toLowerCase() : null
  return INTERFACE_LANGUAGES.find(({ value }) => value === base)?.value ?? DEFAULT_LOCALE
}

export function languageName(locale: unknown, displayLocale = DEFAULT_LOCALE) {
  const language = normalizeLocale(locale) || DEFAULT_LOCALE
  return new Intl.DisplayNames([displayLocale], { type: 'language' }).of(language)
}
