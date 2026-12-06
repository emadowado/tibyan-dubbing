import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Globe, Headphones, MapPin, Share2, Sparkles } from 'lucide-react'
import {
  Button, CitationChip, ContentSkeleton, DateTime, EmptyState, ErrorState, ExampleBadge, Icon, LectureCard, LinkButton, MaajimMark,
  SegmentedControl, Skeleton, Tabs, type TabItem,
} from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { ApiError, useApi, type LectureDetail, type LecturePage } from '../lib/api'
import { cx } from '../lib/cx'
import { formatDuration, parseTimeParam } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery'
import { CaptionSettingsSheet } from '../player/CaptionSettings'
import { LanguageSheet } from '../player/LanguageSheet'
import { Player } from '../player/Player'
import { usePlayer } from '../player/PlayerProvider'
import { ShareSheet } from '../player/ShareSheet'
import { Transcript } from '../player/Transcript'
import { activeIndex } from '../player/sync'
import { useSaved } from '../lib/offline'
import { useCardData } from './cards'
import { LocationSheet } from './LocationSheet'
import { SaveOffline } from './SaveOffline'
import { ZubdaSection } from './ZubdaSection'
// the معاجم panel (and its Markdown renderer) loads only when opened
const Chat = lazy(() => import('./maajem/Chat').then((m) => ({ default: m.Chat })))

type Sheet = 'lang' | 'captions' | 'share' | 'place' | null

/** «المحتويات»: timestamp chip · title · duration; the playing chapter carries the saffron bar. */
function Chapters() {
  const { t } = useLang()
  const p = usePlayer()
  const l = p.lecture!
  const total = p.duration || l.duration_seconds || 0
  const now = activeIndex(l.chapters, p.current)
  if (!l.chapters.length) return <p className="py-4 text-body-sm text-text-secondary">{t('lecture.chaptersNone')}</p>
  return (
    <ol className="divide-y divide-border-subtle">
      {l.chapters.map((c, i) => {
        const start = c.start_ms / 1000
        const end = l.chapters[i + 1] ? l.chapters[i + 1].start_ms / 1000 : total
        const on = p.started && i === now
        return (
          <li key={c.id} aria-current={on || undefined} className={cx('border-s-[3px]', on ? 'border-saffron bg-surface-saffron-tint' : 'border-transparent')}>
            <button type="button" onClick={() => { p.seek(start); if (!p.playing) p.play() }} className="t-layer flex min-h-14 w-full items-center gap-3 px-2 text-start">
              <bdi dir="ltr" className="tabular w-14 shrink-0 rounded-xs bg-surface-sunken py-1 text-center text-caption">{formatDuration(start)}</bdi>
              <span lang="ar" className="min-w-0 flex-1 text-body-sm font-medium">{c.title}</span>
              {c.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
              {end > start && <bdi dir="ltr" className="tabular shrink-0 text-caption text-text-tertiary">{formatDuration(end - start)}</bdi>}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function Clips() {
  const { t, lang } = useLang()
  const l = usePlayer().lecture!
  if (!l.clips.length) return <p className="py-4 text-body-sm text-text-secondary">{t('lecture.clipsNone')}</p>
  const title = pick(l.title_ar, l.title_translations, lang).text
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {l.clips.map((c) => (
        <li key={c.id} className="space-y-1 rounded-md bg-surface p-3 shadow-0">
          <p className="flex items-center gap-2">
            <Link to={`/clips/${c.id}`} lang="ar" className="min-h-touch flex-1 text-body-sm font-semibold text-text-primary">{c.title}</Link>
            {c.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
            <bdi dir="ltr" className="tabular text-caption text-text-tertiary">{formatDuration((c.end_ms - c.start_ms) / 1000)}</bdi>
          </p>
          <CitationChip lang={lang} label={t('lecture.citation')} excerptLabel={t('zubda.excerpt')} citation={{ lectureId: String(l.id), lectureTitle: title, start: c.start_ms / 1000 }} />
        </li>
      ))}
    </ul>
  )
}

/** «اسأل معاجم»: mobile → the full /maajem page scoped to this lecture; desktop → opens the 400px side panel (one surface). */
function AskMaajem({ onPanel }: { onPanel?: () => void }) {
  const { t } = useLang()
  const l = usePlayer().lecture!
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg bg-surface p-5 shadow-0">
      <MaajimMark size={40} />
      <p className="text-body-sm text-text-secondary">{t('lecture.maajemBody')}</p>
      {onPanel
        ? <Button variant="primary" onClick={onPanel}>{t('lecture.maajemCta')}</Button>
        : <LinkButton to={`/maajem?lecture=${l.id}`} variant="primary">{t('lecture.maajemCta')}</LinkButton>}
    </div>
  )
}

function Related({ l }: { l: LectureDetail }) {
  const { t } = useLang()
  const { toCard, labels } = useCardData()
  const by = l.topics[0] ? `topic=${l.topics[0]}` : l.sheikh ? `sheikh=${l.sheikh.id}` : ''
  const { data } = useApi<LecturePage>(`/api/lectures?${by}&page_size=4`)
  const items = data?.items.filter((x) => x.id !== l.id).slice(0, 3) ?? []
  if (!items.length) return null
  return (
    <section aria-labelledby="related" className="space-y-2">
      <h2 id="related" className="text-h3">{t('lecture.related')}</h2>
      <ul>{items.map((x) => <li key={x.id}><LectureCard data={toCard(x)} variant="list" labels={labels} /></li>)}</ul>
    </section>
  )
}

/** V-03 Lecture hub: player on top, meta, action row, tabs; desktop adds a sticky synced-transcript panel. */
export default function Lecture() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { t, lang } = useLang()
  const p = usePlayer()
  const desktop = useMediaQuery(DESKTOP)
  // ?preview=1: staff «معاينة كزائر» of an unpublished lecture (admin session cookie; 401/403 for visitors)
  const { data, error, loading, retry } = useApi<LectureDetail>(params.get('preview') === '1' ? `/api/admin/lectures/${id}/preview` : `/api/lectures/${id}`)
  const l = data && String(data.id) === id ? data : undefined
  const showSkel = useDelayed(loading && !l)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [tab, setTab] = useState<string | null>(params.get('tab'))
  const tParam = parseTimeParam(params.get('t'))
  const [flashAt, setFlashAt] = useState<number | null>(null)
  const saved = useSaved().some((x) => x.id === Number(id))
  const [panel, setPanel] = useState<'transcript' | 'maajem'>(params.get('tab') === 'maajem' ? 'maajem' : 'transcript')
  const [panelConv, setPanelConv] = useState<string | null>(null)

  const title = l ? pick(l.title_ar, l.title_translations, lang) : null
  usePageTitle(title?.text ?? t('pages.lecture'))

  // ?t= seeks (on load, and when an in-page citation chip changes it); ?lang= picks captions/dubbing
  useEffect(() => {
    if (!l) return
    p.load(l, { t: tParam, lang: params.get('lang') })
    if (tParam !== null) {
      setFlashAt(tParam)
      if (!desktop) setTab('transcript') // a citation chip shows the highlighted transcript line
      const id = setTimeout(() => setFlashAt(null), 2400)
      return () => clearTimeout(id)
    }
  }, [l, tParam]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error)
    return (
      <div className="mx-auto max-w-content px-gutter py-6">
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title={t('lecture.notFound')} body={t('lecture.notFoundBody')} action={<LinkButton to="/lectures" variant="secondary">{t('pages.lectures')}</LinkButton>} />
        ) : (
          <ErrorState title={t('lecture.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
        )}
      </div>
    )

  if (!l || p.lecture?.id !== l.id)
    return showSkel ? (
      <div role="status" className="mx-auto max-w-content space-y-4 xl:px-gutter xl:py-6">
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="aspect-video w-full rounded-none xl:rounded-lg" />
        <div className="space-y-2 px-gutter xl:px-0"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-4 w-1/4" /></div>
      </div>
    ) : null

  const readTranscript = () => setTab('transcript')
  const tabs: TabItem[] = [
    { id: 'zubda', label: t('lecture.tabZubda'), content: <ZubdaSection l={l} onTranscript={readTranscript} /> },
    { id: 'contents', label: t('lecture.tabContents'), content: <Chapters /> },
    ...(desktop ? [] : [{ id: 'transcript', label: t('lecture.tabTranscript'), content: <Transcript flashAt={flashAt} /> }]),
    { id: 'clips', label: t('lecture.tabClips'), content: <Clips /> },
    { id: 'maajem', label: t('lecture.tabMaajem'), content: <AskMaajem onPanel={desktop ? () => setPanel('maajem') : undefined} /> },
  ]
  const fallback = tParam !== null && !desktop ? 'transcript' : l.zubda_published ? 'zubda' : 'contents'
  const current = tabs.some((x) => x.id === tab) ? tab! : fallback
  const sheikh = l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang) : null
  const when = l.scheduled_at ? new Date(l.scheduled_at) : null
  const canToggleAudio = !l.live && l.media.some((m) => m.type === 'audio' && m.url) && l.media.some((m) => m.type === 'video' && (m.url || m.youtube_id))

  return (
    <div className="mx-auto max-w-content xl:grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-6 xl:px-gutter xl:py-6 2xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
        {/* mobile: full-bleed and sticky under the top bar while reading the tabs */}
        <div className="sticky top-topbar z-sticky xl:static xl:overflow-hidden xl:rounded-lg">
          <Player onLanguage={() => setSheet('lang')} onReadTranscript={() => { readTranscript(); document.getElementById('lecture-tabs')?.scrollIntoView() }} />
        </div>

        <div className="space-y-4 px-gutter pt-4 xl:px-0">
          <header className="space-y-1">
            <div className="flex items-start gap-2">
              <h1 lang={title!.lang} className="flex-1 text-h1 font-heading">{title!.text}</h1>
              {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="mt-2" />}
            </div>
            {sheikh && <Link to={`/sheikhs/${l.sheikh!.id}`} lang={sheikh.lang} className="inline-flex min-h-touch items-center text-body">{sheikh.text}</Link>}
            {l.place && (
              <button type="button" aria-label={`${t('location.show')}: ${l.place.name}`} onClick={() => setSheet('place')} className="t-layer -ms-2 inline-flex min-h-touch items-center gap-1.5 rounded-pill px-2 text-body-sm text-text-secondary">
                <Icon icon={MapPin} size={20} />
                <span lang="ar" className="underline decoration-dotted underline-offset-4">{l.place.name}</span>
              </button>
            )}
            <div className="flex flex-wrap items-center gap-x-3 text-body-sm text-text-secondary">
              {when && <DateTime date={when} lang={lang} weekday={false} zoneLabel={t('common.makkahTime')} />}
              {l.duration_seconds ? <span>{t('lecture.duration')}: <bdi dir="ltr" className="tabular">{formatDuration(l.duration_seconds)}</bdi></span> : null}
            </div>
          </header>

          <div className="-mx-gutter flex gap-2 overflow-x-auto px-gutter xl:mx-0 xl:px-0">
            <Button variant="tonal" leadingIcon={Globe} onClick={() => setSheet('lang')}>{t('lecture.language')}</Button>
            <Button variant="tonal" leadingIcon={Sparkles} onClick={() => { setTab('zubda'); document.getElementById('lecture-tabs')?.scrollIntoView() }}>{t('lecture.tabZubda')}</Button>
            <Button variant="tonal" leadingIcon={Share2} onClick={() => setSheet('share')}>{t('lecture.share')}</Button>
            {canToggleAudio && (
              <Button variant={p.audioOnly ? 'primary' : 'tonal'} aria-pressed={p.audioOnly} leadingIcon={Headphones} onClick={() => p.setAudioOnly(!p.audioOnly)}>{t('player.audioOnly')}</Button>
            )}
            <SaveOffline l={l} />
          </div>
          {saved && <p className="text-caption text-text-tertiary">{t('offline.needsApp')}</p>}

          <div id="lecture-tabs" className="scroll-mt-[calc(var(--topbar-h)+56vw)] xl:scroll-mt-[calc(var(--topbar-h)+8px)]">
            <Tabs label={t('lecture.tabsLabel')} items={tabs} value={current} onChange={setTab} />
          </div>
          <Related l={l} />
        </div>
      </div>

      {desktop && (
        <aside aria-label={panel === 'maajem' ? t('maajem.name') : t('lecture.tabTranscript')} className="min-w-0">
          <div className={cx('sticky top-[calc(var(--topbar-h)+16px)] flex flex-col rounded-lg bg-surface shadow-0', panel === 'maajem' ? 'h-[calc(100vh-var(--topbar-h)-32px)]' : 'max-h-[calc(100vh-var(--topbar-h)-32px)]')}>
            <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-3 py-2">
              <SegmentedControl label={t('lecture.tabsLabel')} className="flex-1 [&>legend]:sr-only" value={panel} onChange={setPanel}
                options={[{ value: 'transcript', label: t('maajem.panelTranscript') }, { value: 'maajem', label: t('maajem.name') }]} />
            </div>
            {panel === 'transcript' ? (
              <div data-scroll className="relative min-h-0 flex-1 overflow-y-auto px-4 py-3">
                <Transcript flashAt={flashAt} scroller="panel" />
              </div>
            ) : (
              <>
                <div className="flex shrink-0 justify-end px-3 pt-1">
                  <Link to={panelConv ? `/maajem?c=${panelConv}` : `/maajem?lecture=${l.id}`} className="inline-flex min-h-touch items-center text-label text-link">{t('maajem.openFull')}</Link>
                </div>
                <div className="min-h-0 flex-1">
                  <Suspense fallback={null}><Chat key={l.id} compact lectureId={l.id} onConversation={setPanelConv} /></Suspense>
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      <LanguageSheet open={sheet === 'lang'} onClose={() => setSheet(null)} onAppearance={() => setSheet('captions')} />
      <CaptionSettingsSheet open={sheet === 'captions'} onClose={() => setSheet(null)} />
      <ShareSheet open={sheet === 'share'} onClose={() => setSheet(null)} />
      <LocationSheet place={sheet === 'place' ? l.place : null} onClose={() => setSheet(null)} />
    </div>
  )
}
