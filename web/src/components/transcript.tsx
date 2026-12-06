import type { ReactNode } from 'react'
import { cx } from '../lib/cx'
import { formatDuration } from '../lib/format'
import { speakerLabel } from './admin'

/** Marks every case-insensitive occurrence of `q` with a 2px saffron underline (spec C-31). */
function highlight(text: string, q?: string): ReactNode {
  const needle = q?.trim().toLowerCase()
  if (!needle) return text
  // shortcut: exact substring match on the stored text; M4 maps normalizeArabic() matches back to offsets
  const out: ReactNode[] = []
  const hay = text.toLowerCase()
  let i = 0
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, i)) {
    out.push(text.slice(i, at), <mark key={at} className="bg-transparent text-inherit underline decoration-saffron decoration-2 underline-offset-4">{text.slice(at, at + needle.length)}</mark>)
    i = at + needle.length
  }
  out.push(text.slice(i))
  return out
}

/** C-31 Transcript line: 56px timestamp gutter (a button: seek), friendly speaker label, body-lg text.
 *  Current line = saffron tint + 3px saffron bar at inline-start; `flash` = the 2.4s citation highlight.
 *  Clicking anywhere on the row seeks too; keyboard users use the timestamp button. Render inside an <ol>. */
export function TranscriptLine({ start, speaker, text, current, flash, query, onSeek, lang = 'ar' }: {
  /** seconds */
  start: number
  /** raw id (spk:0 → «الشيخ») or a friendly label */
  speaker?: string
  text: string
  current?: boolean
  flash?: boolean
  query?: string
  onSeek: (seconds: number) => void
  /** language of the transcript text */
  lang?: string
}) {
  const ts = formatDuration(start)
  return (
    <li
      aria-current={current || undefined}
      onClick={() => onSeek(start)}
      className={cx(
        'flex min-h-12 cursor-pointer gap-3 border-s-[3px] py-2 pe-3 transition-colors duration-fast',
        current ? 'border-saffron bg-surface-saffron-tint' : 'border-transparent t-layer',
        flash && 't-flash',
      )}
    >
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onSeek(start) }}
        aria-label={`تشغيل من ${ts}`}
        className="t-layer -my-1 flex min-h-touch w-14 shrink-0 items-start justify-center rounded-xs pt-2"
      >
        <bdi dir="ltr" className="tabular text-caption text-text-tertiary">{ts}</bdi>
      </button>
      <div className="min-w-0 flex-1">
        {speaker && <p className="text-caption font-semibold text-text-secondary">{speaker.startsWith('spk') ? speakerLabel(speaker) : speaker}</p>}
        <p lang={lang} className="text-body-lg">{highlight(text, query)}</p>
      </div>
    </li>
  )
}
