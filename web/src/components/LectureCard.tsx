import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Play } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatDuration } from '../lib/format'
import { LogoSymbol } from './brand/Logo'
import { ExampleBadge, LiveLabel, NextLabel } from './badges'
import { Icon } from './Icon'

export type LectureCardData = {
  href: string
  title: string
  sheikh: string
  place?: string
  /** pre-formatted Hijri date, e.g. formatHijri(date) */
  date?: string
  /** seconds; rendered with Western digits in <bdi dir="ltr"> */
  duration?: number
  poster?: string
  /** example datum → «مثال» on the media */
  example?: boolean
  /** only when a real live stream URL exists */
  live?: boolean
  /** pre-formatted «الدرس القادم» time */
  next?: string
  /** language codes with published tracks, e.g. ['ar', 'en'] */
  languages?: string[]
  /** language of title/sheikh when it differs from the page (e.g. an Arabic title in the English UI) */
  lang?: string
}

/** Translated labels for the badges inside the card; Arabic defaults. */
export type LectureCardLabels = Partial<Record<'example' | 'exampleSr' | 'live' | 'next', string>>

type Variant = 'hero' | 'row' | 'list' | 'grid'

/** Media with arch-top mask (row/grid/hero) or 12px thumbnail (list). No poster → tinted placeholder with the symbol. */
function Media({ d, variant, labels }: { d: LectureCardData; variant: Variant; labels: LectureCardLabels }) {
  const list = variant === 'list'
  return (
    <div
      className={cx(
        'relative shrink-0 overflow-hidden bg-surface-tint',
        list ? 'h-[72px] w-28 rounded-thumb' : 'arch-mask w-full',
        variant === 'hero' ? 'aspect-[16/10] xl:aspect-[21/9]' : !list && 'aspect-[260/164]',
      )}
    >
      {d.poster ? (
        <img src={d.poster} alt="" loading="lazy" className="size-full object-cover transition-transform duration-base ease-standard group-hover:scale-[1.02] reduced:group-hover:scale-100" />
      ) : (
        <div className="flex size-full items-center justify-center opacity-60">
          <LogoSymbol height={list ? 30 : 48} />
        </div>
      )}
      {variant === 'hero' && <div aria-hidden="true" className="absolute inset-0" style={{ background: 'var(--scrim-media)' }} />}
      {d.example && !list && <ExampleBadge label={labels.example} srLabel={labels.exampleSr} className="absolute top-[22%] start-3" />}
      {d.duration !== undefined && variant !== 'hero' && (
        <bdi dir="ltr" className="tabular absolute bottom-2 end-2 rounded-xs bg-[rgb(0_0_0/0.72)] px-1.5 text-caption text-caption-text">
          {formatDuration(d.duration)}
        </bdi>
      )}
    </div>
  )
}

const Langs = ({ codes }: { codes?: string[] }) =>
  codes?.length ? <bdi dir="ltr" className="text-caption uppercase tracking-normal text-text-tertiary">{codes.join(' · ')}</bdi> : null

/** C-08 Lecture card. The whole card is one link; pass save/share icon buttons via `actions` (rendered outside the link). */
export function LectureCard({ data: d, variant = 'row', actions, ctaLabel = 'شاهد الدرس', labels = {}, className, headingLevel = 3 }: {
  /** 2 when the card follows an h1 directly (no section heading in between) */
  headingLevel?: 2 | 3
  data: LectureCardData
  variant?: Variant
  actions?: ReactNode
  ctaLabel?: string
  labels?: LectureCardLabels
  className?: string
}) {
  const link = 'group block rounded-lg transition-shadow duration-fast hover:shadow-1 t-press'

  if (variant === 'hero')
    return (
      <article className={cx('relative', className)}>
        <Link to={d.href} className={cx(link, 'relative overflow-hidden')}>
          <Media d={d} variant="hero" labels={labels} />
          <div className="absolute start-0 end-0 bottom-0 flex flex-col items-start gap-2 p-4 text-on-scrim xl:p-8">
            <div className="flex flex-wrap items-center gap-2">
              {d.live && <LiveLabel label={labels.live} />}
              {d.next && <NextLabel when={d.next} label={labels.next} />}
            </div>
            <h2 lang={d.lang} className="text-display font-heading">{d.title}</h2>
            <p className="text-body-sm">
              {d.sheikh}
              {d.place && <> · {d.place}</>}
              {d.date && <> · {d.date}</>}
            </p>
            <span className="mt-2 inline-flex h-11 items-center gap-2 rounded-md bg-saffron px-5 text-body-sm font-semibold text-on-saffron">
              <Icon icon={Play} size={20} />
              {ctaLabel}
            </span>
          </div>
        </Link>
        {actions && <div className="absolute top-3 end-3 flex gap-1">{actions}</div>}
      </article>
    )

  const H = `h${headingLevel}` as 'h2' | 'h3'
  if (variant === 'list')
    return (
      <article className={cx('flex items-center gap-1', className)}>
        <Link to={d.href} className={cx(link, 'flex min-h-[88px] min-w-0 flex-1 items-center gap-3 p-2')}>
          <Media d={d} variant="list" labels={labels} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <H lang={d.lang} className="line-clamp-2 text-body-sm font-semibold">{d.title}</H>
              {d.example && <ExampleBadge label={labels.example} srLabel={labels.exampleSr} />}
            </div>
            <p className="truncate text-label text-text-secondary">{d.sheikh}</p>
            <p className="flex flex-wrap gap-x-2 text-caption text-text-tertiary">
              {d.date && <span>{d.date}</span>}
              <Langs codes={d.languages} />
            </p>
          </div>
          <Icon icon={ChevronRight} size={20} mirror className="text-text-tertiary" />
        </Link>
        {actions}
      </article>
    )

  // row (260 wide, horizontal scrollers) and grid (fluid)
  return (
    <article className={cx('relative', variant === 'row' ? 'w-[260px] shrink-0 snap-start' : 'w-full', className)}>
      <Link to={d.href} className={cx(link, 'p-0 pb-2')}>
        <Media d={d} variant={variant} labels={labels} />
        <div className="space-y-1 px-1 pt-3">
          <H lang={d.lang} className="line-clamp-2 text-h3">{d.title}</H>
          <p className="text-body-sm text-text-secondary">{d.sheikh}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-caption text-text-tertiary">
            {d.date && <span>{d.date}</span>}
            <Langs codes={d.languages} />
          </p>
          {(d.live || d.next) && <div className="pt-1">{d.live ? <LiveLabel label={labels.live} /> : d.next && <NextLabel when={d.next} label={labels.next} />}</div>}
        </div>
      </Link>
      {actions && <div className="mt-1 flex gap-1">{actions}</div>}
    </article>
  )
}
