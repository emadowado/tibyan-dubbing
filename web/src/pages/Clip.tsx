import { track } from '../lib/events'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, RotateCcw, Share2 } from 'lucide-react'
import { Button, CitationChip, EmptyState, ErrorState, ExampleBadge, Icon, LinkButton, Skeleton } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { ApiError, useApi, type Clip as ClipData, type HomeData, type LectureDetail } from '../lib/api'
import { formatDuration } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { CaptionSettingsSheet } from '../player/CaptionSettings'
import { LanguageSheet } from '../player/LanguageSheet'
import { Player } from '../player/Player'
import { usePlayer } from '../player/PlayerProvider'
import { ShareSheet } from '../player/ShareSheet'

/** V-05 Clip page: plays the clip's [start, end] of its own lecture through the global player; citation + link back to
 *  the full lecture; sharing is the share sheet (a link to this page). Clips are segments of real lectures only. */
export default function Clip() {
  const { id } = useParams()
  const { t, lang } = useLang()
  const navigate = useNavigate()
  const p = usePlayer()
  const clip = useApi<ClipData>(`/api/clips/${id}`)
  const c = clip.data && String(clip.data.id) === id ? clip.data : undefined
  const lec = useApi<LectureDetail>(c ? `/api/lectures/${c.lecture_id}` : null)
  const l = lec.data && c && lec.data.id === c.lecture_id ? lec.data : undefined
  const all = useApi<HomeData>('/api/home').data?.clips ?? []
  const [sheet, setSheet] = useState<'lang' | 'captions' | 'share' | null>(null)
  const showSkel = useDelayed(!c && !clip.error)
  usePageTitle(c?.title ?? t('pages.clip'))

  useEffect(() => { if (c) track(c.lecture_id, 'clip_open') }, [c?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (l && c) p.load(l, { t: c.start_ms / 1000, end: c.end_ms / 1000 })
  }, [l?.id, c?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const err = clip.error ?? lec.error
  if (err)
    return (
      <div className="mx-auto max-w-content px-gutter py-6">
        {err instanceof ApiError && err.status === 404 ? (
          <EmptyState title={t('clip.notFound')} body={t('clip.notFoundBody')} action={<LinkButton to="/lectures" variant="secondary">{t('pages.lectures')}</LinkButton>} />
        ) : (
          <ErrorState title={t('clip.error')} action={<Button variant="secondary" onClick={() => { clip.retry(); lec.retry() }}>{t('common.retry')}</Button>} />
        )}
      </div>
    )
  if (!c || !l || p.lecture?.id !== l.id || !p.range)
    return showSkel ? (
      <div role="status" className="mx-auto max-w-[360px] space-y-3 px-gutter py-4">
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="aspect-[9/16] w-full rounded-lg" />
        <Skeleton className="h-6 w-2/3" />
      </div>
    ) : null

  const start = c.start_ms / 1000
  const end = c.end_ms / 1000
  const title = pick(l.title_ar, l.title_translations, lang).text
  const done = !p.playing && p.current >= end - 0.25
  const i = all.findIndex((x) => x.id === c.id)
  const prev = i > 0 ? all[i - 1] : undefined
  const next = i >= 0 ? all[i + 1] : undefined
  const step = (to: ClipData | undefined, label: string, icon: typeof ChevronLeft) =>
    to ? (
      <Link to={`/clips/${to.id}`} aria-label={`${label}: ${to.title}`} className="t-layer inline-flex min-h-touch items-center gap-1 rounded-pill border border-border-strong px-3 text-label text-text-primary">
        <Icon icon={icon} size={20} mirror />{label}
      </Link>
    ) : <span />

  return (
    <div className="mx-auto max-w-[360px] space-y-3 px-gutter py-4">
      <div className="overflow-hidden rounded-lg">
        <Player vertical onLanguage={() => setSheet('lang')} onReadTranscript={() => navigate(`/lecture/${l.id}?t=${Math.floor(start)}`)} />
      </div>
      <div className="flex items-start gap-2">
        <h1 lang="ar" className="flex-1 text-h2 font-heading">{c.title}</h1>
        {c.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="mt-1.5" />}
      </div>
      <p className="text-caption text-text-secondary">
        {t('clip.from')} · <bdi dir="ltr" className="tabular">{formatDuration(start)}–{formatDuration(end)}</bdi>
      </p>
      <CitationChip lang={lang} label={t('lecture.citation')} citation={{ lectureId: String(l.id), lectureTitle: title, start }} />
      {done && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-md bg-surface-saffron-tint px-3 py-1">
          <span className="text-body-sm font-medium">{t('clip.ended')}</span>
          <Button variant="ghost" size="sm" leadingIcon={RotateCcw} onClick={() => { p.seek(start); p.play() }}>{t('clip.replay')}</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <LinkButton to={`/lecture/${l.id}`} variant="primary">{t('clip.full')}</LinkButton>
        <Button variant="secondary" leadingIcon={Share2} onClick={() => setSheet('share')}>{t('clip.share')}</Button>
      </div>
      {(prev || next) && (
        <nav aria-label={t('clip.nav')} className="flex items-center justify-between">
          {step(prev, t('clip.prev'), ChevronLeft)}
          {step(next, t('clip.next'), ChevronRight)}
        </nav>
      )}
      <LanguageSheet open={sheet === 'lang'} onClose={() => setSheet(null)} onAppearance={() => setSheet('captions')} />
      <CaptionSettingsSheet open={sheet === 'captions'} onClose={() => setSheet(null)} />
      <ShareSheet open={sheet === 'share'} onClose={() => setSheet(null)} clipId={c.id} />
    </div>
  )
}
