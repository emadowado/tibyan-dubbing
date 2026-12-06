import { UI_LANGUAGES } from '../components'

/** Native name of a caption/dubbing language: our curated list first, then the browser's own name for it. */
export function langName(code: string) {
  const ui = UI_LANGUAGES.find((l) => l.code === code)
  if (ui) return ui.native
  try { return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code } catch { return code }
}
