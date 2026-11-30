/** Configurator languages and localized text. */

export const LOCALES = ['es', 'en', 'pt', 'fr', 'de', 'ja', 'zh'] as const
export type Locale = (typeof LOCALES)[number]
/** Text in every configurator language. */
export type Localized = Record<Locale, string>

/** Same text in every language. */
export const same = (text: string): Localized => ({ es: text, en: text, pt: text, fr: text, de: text, ja: text, zh: text })
/** Builds a Localized from a per-locale function. */
export const each = (f: (locale: Locale) => string): Localized => Object.fromEntries(LOCALES.map((l) => [l, f(l)])) as Localized
/** Localized from the texts in `LOCALES` order (es, en, pt, fr, de, ja, zh). */
export const tr = (es: string, en: string, pt: string, fr: string, de: string, ja: string, zh: string): Localized => ({ es, en, pt, fr, de, ja, zh })
