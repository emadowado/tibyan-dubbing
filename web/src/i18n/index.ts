import i18n from 'i18next'
import ICU from 'i18next-icu'
import { initReactI18next, useTranslation } from 'react-i18next'
import type { UiLang } from '../lib/format'
import ar from './locales/ar.json'

/** UI language (prompt §6.7): Arabic is the source and the fallback for any missing key. */
export const LANGS: UiLang[] = ['ar', 'en', 'ur', 'id', 'tr', 'fr']
export const RTL = new Set<UiLang>(['ar', 'ur'])
export const LANG_KEY = 'tibyan_lang'
export const isLang = (x: unknown): x is UiLang => LANGS.includes(x as UiLang)

/** ?lang=xx (QR deep link, V-16) wins, then the saved choice, then Arabic. Same order as the pre-paint script in index.html. */
function initial(): { lang: UiLang; unsupported: boolean } {
  const q = new URLSearchParams(location.search).get('lang')
  if (isLang(q)) {
    try { localStorage.setItem(LANG_KEY, q) } catch { /* private mode */ }
    return { lang: q, unsupported: false }
  }
  let saved: string | null = null
  try { saved = localStorage.getItem(LANG_KEY) } catch { /* private mode */ }
  return { lang: isLang(saved) ? saved : 'ar', unsupported: q !== null }
}

const start = initial()
/** true when the QR link asked for a language we don't have → the shell offers the language sheet once. */
export const unsupportedQueryLang = start.unsupported

function applyDocument(lang: string) {
  const d = document.documentElement
  d.lang = lang
  d.dir = RTL.has(lang as UiLang) ? 'rtl' : 'ltr'
}

i18n.use(ICU).use(initReactI18next).init({
  resources: { ar: { translation: ar } }, // Arabic is bundled (source + fallback); the other five load on demand
  lng: 'ar',
  fallbackLng: 'ar',
  supportedLngs: LANGS,
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
})
applyDocument(start.lang)

const bundles = import.meta.glob<{ default: object }>('./locales/!(ar).json')
async function load(lang: UiLang) {
  if (lang === 'ar' || i18n.hasResourceBundle(lang, 'translation')) return
  i18n.addResourceBundle(lang, 'translation', (await bundles[`./locales/${lang}.json`]()).default)
}
/** Resolves once the starting language is loaded; main.tsx renders after it so there is no flash of Arabic. */
export const i18nReady = load(start.lang).then(() => i18n.changeLanguage(start.lang))
i18n.on('languageChanged', applyDocument)

export function setLanguage(lang: UiLang) {
  try { localStorage.setItem(LANG_KEY, lang) } catch { /* private mode */ }
  void load(lang).then(() => i18n.changeLanguage(lang))
}

/** t() plus the current UI language typed for the format helpers (numerals, Hijri dates). */
export function useLang() {
  const { t, i18n: inst } = useTranslation()
  const lang = (isLang(inst.resolvedLanguage) ? inst.resolvedLanguage : 'ar') as UiLang
  return { t, lang }
}

/** A translated field from the API ({ title_ar, title_translations }) with its own lang for correct shaping/direction. */
export function pick(ar: string, translations: Record<string, string> | undefined, lang: UiLang) {
  const v = lang !== 'ar' && translations?.[lang]
  return v ? { text: v, lang } : { text: ar, lang: 'ar' as UiLang }
}

export default i18n
