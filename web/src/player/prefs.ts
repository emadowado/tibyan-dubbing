/** Preferred caption language (Settings + language sheet); the player applies it when the lecture publishes it. */
export const CAPTION_LANG_KEY = 'tibyan_caption_lang'
/** Caption appearance (spec §6.5), saved on the device. */
export const CAPTION_PREFS_KEY = 'tibyan_captions'

export type CaptionPrefs = { size: 16 | 20 | 26 | 32; color: 'white' | 'saffron'; bg: 'none' | 'semi' | 'solid'; position: 'bottom' | 'top' }
export const DEFAULT_CAPTIONS: CaptionPrefs = { size: 20, color: 'white', bg: 'semi', position: 'bottom' }

export function loadCaptionPrefs(): CaptionPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(CAPTION_PREFS_KEY) ?? '{}') as Partial<CaptionPrefs>
    return { ...DEFAULT_CAPTIONS, ...raw }
  } catch {
    return DEFAULT_CAPTIONS
  }
}

export function saveCaptionPrefs(p: CaptionPrefs) {
  try { localStorage.setItem(CAPTION_PREFS_KEY, JSON.stringify(p)) } catch { /* private mode */ }
}

/** Inline style for a caption line: size in rem so the text-size setting scales it; colours from spec §6.5. */
export function captionStyle(p: CaptionPrefs, lang?: string | null): React.CSSProperties {
  return {
    // a phone-width player can't fit 26/32px captions in 2 lines; cap by viewport width
    fontSize: `min(${p.size / 16}rem, ${p.size / 5}vw)`,
    lineHeight: lang === 'ur' ? 2 : lang === 'ar' ? 1.6 : 1.4,
    color: p.color === 'saffron' ? '#F2C572' : '#FFFFFF',
    background: p.bg === 'semi' ? 'rgba(0,0,0,0.78)' : p.bg === 'solid' ? '#000000' : 'transparent',
    textShadow: p.bg === 'none' ? '0 1px 2px #000, 0 0 4px #000' : undefined,
  }
}
