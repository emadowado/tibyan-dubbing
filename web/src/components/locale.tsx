import { useId } from 'react'
import { Check, Contrast, Moon, Sun } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatDateParts, outsideMakkah, type UiLang } from '../lib/format'
import { useTheme, type DisplayPrefs } from '../theme/ThemeProvider'
import { Icon } from './Icon'
import { SegmentedControl } from './Tabs'

/** C-34 Date/time: Hijri (Umm al-Qura) primary, Gregorian secondary in tertiary, numerals per UI language (§8.4),
 *  each part isolated in <bdi>. Times are Makkah time; «بتوقيت مكة» shows when the visitor's zone differs. */
export function DateTime({ date, lang = 'ar', time, weekday = true, zoneLabel = 'بتوقيت مكة', showZone, className }: {
  date: Date
  lang?: UiLang
  time?: boolean
  weekday?: boolean
  zoneLabel?: string
  /** default: only when the visitor is outside Makkah time */
  showZone?: boolean
  className?: string
}) {
  const p = formatDateParts(date, lang, weekday)
  const zone = time && (showZone ?? outsideMakkah())
  return (
    <time dateTime={date.toISOString()} className={cx('inline-flex flex-wrap items-baseline gap-x-1.5', className)}>
      <bdi>{p.hijri}</bdi>
      <span aria-hidden="true" className="text-text-tertiary">·</span>
      <bdi className="text-text-tertiary">{p.gregorian}</bdi>
      {time && (
        <>
          <span aria-hidden="true" className="text-text-tertiary">·</span>
          <bdi className="tabular">{p.time}</bdi>
          {zone && <span className="text-caption text-text-tertiary">{zoneLabel}</span>}
        </>
      )}
    </time>
  )
}

/** C-35 Theme: «تلقائي» · «فاتح» · «داكن», persisted by the ThemeProvider. */
export function ThemeControl({ label = 'السمة', labels = ['تلقائي', 'فاتح', 'داكن'], className }: { label?: string; labels?: [string, string, string]; className?: string }) {
  const { theme, update } = useTheme()
  return (
    <SegmentedControl<DisplayPrefs['theme']>
      label={label}
      value={theme}
      onChange={(t) => update({ theme: t })}
      className={className}
      options={[
        { value: 'auto', label: labels[0], icon: Contrast },
        { value: 'light', label: labels[1], icon: Sun },
        { value: 'dark', label: labels[2], icon: Moon },
      ]}
    />
  )
}

export type UiLanguage = { code: UiLang; native: string; english: string }
/** The six UI languages (prompt §6.7); native names never translated. */
export const UI_LANGUAGES: UiLanguage[] = [
  { code: 'ar', native: 'العربية', english: 'Arabic' },
  { code: 'en', native: 'English', english: 'English' },
  { code: 'ur', native: 'اردو', english: 'Urdu' },
  { code: 'id', native: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'tr', native: 'Türkçe', english: 'Turkish' },
  { code: 'fr', native: 'Français', english: 'French' },
]

/** C-35 Language list: one row per language, native name (17) + English name (13 tertiary), check on the selected row,
 *  `lang` per row (rows keep the page alignment). Native radios: arrow keys move and select. Switching html lang/dir is the caller's (M3 i18n). */
export function LanguageList({ languages = UI_LANGUAGES, value, onChange, label = 'لغة الواجهة' }: {
  languages?: UiLanguage[]
  value: UiLang
  onChange: (code: UiLang) => void
  label?: string
}) {
  const name = useId()
  return (
    <fieldset>
      <legend className="mb-1.5 text-label text-text-secondary">{label}</legend>
      <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
        {languages.map((l) => {
          const on = l.code === value
          return (
            <label key={l.code} className="t-layer flex min-h-14 cursor-pointer items-center gap-3 px-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-focus">
              <input type="radio" name={name} value={l.code} checked={on} onChange={() => onChange(l.code)} className="sr-only" />
              <span className="min-w-0 flex-1">
                <span lang={l.code} className={cx('block text-body', on && 'font-semibold')}>{l.native}</span>
                {l.english !== l.native && <span lang="en" className="block text-caption text-text-tertiary">{l.english}</span>}
              </span>
              {on && <Icon icon={Check} className="text-link" />}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
