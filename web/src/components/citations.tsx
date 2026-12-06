import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Download, Image, Share2, TextQuote } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatDuration, localDigits, type UiLang } from '../lib/format'
import { ExampleBadge } from './badges'
import { Button } from './Button'
import { TopicChip } from './Chip'
import { ArchPlay, Icon } from './Icon'

export type Citation = {
  lectureId: string
  lectureTitle: string
  /** seconds */
  start: number
  /** transcript excerpt (2–4 lines) for «عرض المقتطف» */
  excerpt?: string
}

/** `/lecture/:id?t=SECONDS` — the lecture page seeks and flashes the transcript line (2.4s, .t-flash). */
export const citationHref = (c: Citation) => `/lecture/${encodeURIComponent(c.lectureId)}?t=${Math.floor(c.start)}`

/** C-23 Citation chip: «الدرس: [العنوان] · ١٢:٣٤». Timestamp in UI digits (spec §8.4), isolated in <bdi>.
 *  With an excerpt, a sibling «عرض المقتطف» button opens a small popover. */
export function CitationChip({ citation: c, lang = 'ar', label = 'الدرس', excerptLabel = 'عرض المقتطف', className }: { citation: Citation; lang?: UiLang; label?: string; excerptLabel?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const pop = useId()
  const wrap = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  return (
    <span ref={wrap} className={cx('relative inline-flex min-w-0 max-w-full items-center', className)}>
      <Link to={citationHref(c)} className="t-hit group inline-flex min-h-touch min-w-0 max-w-full items-center no-underline">
        <span
          className={cx(
            't-visual t-press inline-flex h-9 min-w-0 items-center gap-1.5 rounded-pill border border-border-strong bg-surface px-3 text-label text-text-primary transition-colors duration-fast',
            'group-hover:border-saffron-text group-hover:bg-surface-saffron-tint',
          )}
        >
          <ArchPlay size={16} aria-hidden="true" className="shrink-0 text-link" />
          <span className="truncate">{label}: {c.lectureTitle}</span>
          <span aria-hidden="true">·</span>
          <bdi className="tabular shrink-0">{localDigits(formatDuration(c.start), lang)}</bdi>
        </span>
      </Link>
      {c.excerpt && (
        <button
          type="button"
          aria-label={excerptLabel}
          aria-expanded={open}
          aria-controls={pop}
          onClick={() => setOpen(!open)}
          className="t-tip t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-text-secondary"
        >
          <Icon icon={TextQuote} size={20} />
        </button>
      )}
      {open && (
        <span id={pop} role="note" className="t-enter absolute top-full start-0 z-popover mt-1 block w-[min(320px,80vw)] rounded-sm bg-surface-raised p-3 text-body-sm text-text-primary shadow-2">
          <span lang="ar" dir="rtl" className="line-clamp-4 block">{c.excerpt}</span>
        </span>
      )}
    </span>
  )
}

export type ZubdaPoint = { text: string; citation: Citation }

/** C-24 «الزبدة» card: 2px saffron threshold line (NOT the illumination border — that is Quran-only, Appendix B #12),
 *  eyebrow, 3–7 numbered points each with a citation chip, key terms, labelled actions, source line. */
/** Default (Arabic) labels of C-24; pass translated ones from i18n. */
export type ZubdaLabels = { eyebrow: string; terms: string; source: string; reviewer: string; copy: string; shareText: string; shareImage: string; pdf: string; excerpt: string; citation: string; example: string; exampleSr: string }
const ZUBDA_AR: ZubdaLabels = { eyebrow: 'الزبدة', terms: 'مصطلحات', source: 'ملخص مُعدّ من محتوى الدرس', reviewer: 'راجعه', copy: 'نسخ', shareText: 'مشاركة النص', shareImage: 'مشاركة كصورة', pdf: 'تنزيل PDF', excerpt: 'عرض المقتطف', citation: 'الدرس', example: 'مثال', exampleSr: 'بيانات توضيحية غير حقيقية' }

export function ZubdaCard({ points, terms, example, reviewer, lang = 'ar', labels, onCopy, onShareText, onShareImage, onDownloadPdf, className }: {
  points: ZubdaPoint[]
  terms?: string[]
  example?: boolean
  /** admin only: «راجعه: …» */
  reviewer?: string
  lang?: UiLang
  labels?: Partial<ZubdaLabels>
  onCopy?: () => void
  onShareText?: () => void
  onShareImage?: () => void
  onDownloadPdf?: () => void
  className?: string
}) {
  const hid = useId()
  const L = { ...ZUBDA_AR, ...labels }
  if (import.meta.env.DEV && (points.length < 3 || points.length > 7)) console.warn('ZubdaCard: 3–7 points expected (prompt §6.4)')
  const actions = [
    [onCopy, Copy, L.copy], [onShareText, Share2, L.shareText], [onShareImage, Image, L.shareImage], [onDownloadPdf, Download, L.pdf],
  ] as const
  return (
    <article aria-labelledby={hid} className={cx('rounded-lg bg-surface p-5 shadow-0', className)}>
      <div aria-hidden="true" className="h-0.5 w-8 bg-saffron" />
      <div className="mt-2 flex items-center gap-2">
        <h2 id={hid} className="text-caption font-semibold text-saffron-text">{L.eyebrow}</h2>
        {example && <ExampleBadge label={L.example} srLabel={L.exampleSr} />}
      </div>
      <ol className="mt-4 space-y-4">
        {points.map((pt, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden="true" className="tabular mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-pill bg-surface-saffron-tint text-caption font-semibold text-saffron-text">
              {localDigits(i + 1, lang)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body-lg">{pt.text}</p>
              <CitationChip citation={pt.citation} lang={lang} label={L.citation} excerptLabel={L.excerpt} className="mt-1" />
            </div>
          </li>
        ))}
      </ol>
      {!!terms?.length && (
        <div className="mt-4">
          <h3 className="text-caption text-text-tertiary">{L.terms}</h3>
          <div className="flex flex-wrap gap-x-2">{terms.map((t) => <TopicChip key={t}>{t}</TopicChip>)}</div>
        </div>
      )}
      {actions.some(([fn]) => fn) && (
        <div className="mt-4 flex flex-wrap gap-x-1 border-t border-border-subtle pt-2">
          {actions.map(([fn, icon, label]) => fn && <Button key={label} variant="ghost" size="sm" leadingIcon={icon} onClick={fn}>{label}</Button>)}
        </div>
      )}
      <p className="mt-2 text-caption text-text-tertiary">{L.source}</p>
      {reviewer && <p className="text-caption text-text-tertiary">{L.reviewer}: {reviewer}</p>}
    </article>
  )
}

/** C-25 Quran quotation block. `text` MUST be exact Uthmani text fetched from a trusted source and stored as
 *  fetched with its surah + ayah (prompt §14.1) — never typed, retyped or "fixed". Reference is mandatory.
 *  The only place the illumination double rule is allowed. Never machine-translated: a translation needs its source. */
export function QuranBlock({ text, surah, ayah, translation, lang = 'ar', className }: {
  text: string
  surah: string
  ayah: string | number
  translation?: { text: string; source: string; lang: string }
  lang?: UiLang
  className?: string
}) {
  return (
    <figure className={cx('t-illum rounded-none bg-surface px-5 py-4', className)}>
      <blockquote lang="ar" dir="rtl" className="text-center font-quran text-quran">{text}</blockquote>
      <figcaption className="mt-2 text-center text-caption text-text-tertiary">
        سورة {surah}: <bdi>{localDigits(ayah, lang)}</bdi>
      </figcaption>
      {translation && (
        <div lang={translation.lang} className="mt-3 border-t border-border-subtle pt-3 text-body-sm">
          <p>{translation.text}</p>
          <p className="mt-1 text-caption text-text-tertiary">{translation.source}</p>
        </div>
      )}
    </figure>
  )
}
