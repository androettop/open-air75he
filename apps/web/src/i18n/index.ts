import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next, useTranslation } from 'react-i18next'
import { LOCALES, type Locale, type Localized } from '@open-air75he/protocol'
import { de } from './de'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'
import { ja } from './ja'
import { pt } from './pt'
import { zh } from './zh'

export const LANGUAGES: readonly { code: Locale; label: string }[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
  { code: 'zh', label: '简体中文' },
]

const FALLBACK: Locale = 'en'

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      es: { translation: es },
      en: { translation: en },
      pt: { translation: pt },
      fr: { translation: fr },
      de: { translation: de },
      ja: { translation: ja },
      zh: { translation: zh },
    },
    fallbackLng: FALLBACK,
    supportedLngs: [...LOCALES],
    nonExplicitSupportedLngs: true,
    interpolation: { escapeValue: false },
    detection: { order: ['localStorage', 'navigator'], caches: ['localStorage'], lookupLocalStorage: 'open-air75he.lang' },
  })

const isLocale = (code: string): code is Locale => (LOCALES as readonly string[]).includes(code)

/** Active language, for the texts that come from the protocol package. */
export function useLocale(): Locale {
  const { i18n: instance } = useTranslation()
  const prefix = (instance.resolvedLanguage ?? FALLBACK).slice(0, 2).toLowerCase()
  return isLocale(prefix) ? prefix : FALLBACK
}

/** Picks the active language from a protocol-package text. */
export function useLocalized(): (text: Localized) => string {
  const locale = useLocale()
  return (text) => text[locale]
}

export default i18n
