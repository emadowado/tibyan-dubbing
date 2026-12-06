import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { lowPower } from '../lib/motion'

/** Display + accessibility preferences (prompt §6.7–6.8, spec §9.5). Persisted on device. */
export type DisplayPrefs = {
  theme: 'auto' | 'light' | 'dark' // «تلقائي» / «فاتح» / «داكن»
  contrast: 'auto' | 'high' | 'normal' // auto follows prefers-contrast: more
  motion: 'auto' | 'reduce' | 'normal' // auto follows prefers-reduced-motion
  textSize: 100 | 115 | 130
  readableFont: boolean // «خط واضح»: headings use IBM Plex Sans Arabic
}

export const STORAGE_KEY = 'tibyan_display'
const DEFAULTS: DisplayPrefs = { theme: 'auto', contrast: 'auto', motion: 'auto', textSize: 100, readableFont: false }
const Q = {
  dark: '(prefers-color-scheme: dark)',
  contrast: '(prefers-contrast: more)',
  motion: '(prefers-reduced-motion: reduce)',
}

function load(): DisplayPrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }
  } catch {
    return DEFAULTS
  }
}

const matches = (q: string) => window.matchMedia(q).matches

function resolve(p: DisplayPrefs) {
  return {
    theme: p.theme === 'auto' ? (matches(Q.dark) ? 'dark' : 'light') : p.theme,
    highContrast: p.contrast === 'high' || (p.contrast === 'auto' && matches(Q.contrast)),
    reduceMotion: p.motion === 'reduce' || (p.motion === 'auto' && matches(Q.motion)),
  } as const
}

/** Same logic as the inline pre-paint script in index.html — keep the two in sync. */
function apply(p: DisplayPrefs) {
  const r = resolve(p)
  const d = document.documentElement.dataset
  d.themePref = p.theme
  d.theme = r.theme
  if (r.highContrast) d.contrast = 'high'
  else delete d.contrast
  if (r.reduceMotion) d.motion = 'reduce'
  else if (lowPower()) d.motion = 'lite' // not in the pre-paint script: lite only trims motion, nothing flashes without it
  else delete d.motion
  if (p.textSize !== 100) d.textSize = String(p.textSize)
  else delete d.textSize
  if (p.readableFont) d.font = 'readable'
  else delete d.font
  return r
}

type Ctx = DisplayPrefs & {
  resolved: ReturnType<typeof resolve>
  update: (patch: Partial<DisplayPrefs>) => void
}
const ThemeContext = createContext<Ctx | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState(load)
  const [resolved, setResolved] = useState(() => resolve(prefs))

  useEffect(() => {
    setResolved(apply(prefs))
    // live-follow OS changes for every "auto" preference
    const onChange = () => setResolved(apply(prefs))
    const mqs = Object.values(Q).map((q) => window.matchMedia(q))
    mqs.forEach((m) => m.addEventListener('change', onChange))
    return () => mqs.forEach((m) => m.removeEventListener('change', onChange))
  }, [prefs])

  const update = useCallback((patch: Partial<DisplayPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* storage unavailable (private mode): keep in memory only */
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ ...prefs, resolved, update }), [prefs, resolved, update])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
