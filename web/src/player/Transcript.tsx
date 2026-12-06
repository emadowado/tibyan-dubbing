import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, LocateFixed } from 'lucide-react'
import { Button, ContentSkeleton, ErrorState, IconButton, SearchField, SegmentedControl, Switch, TranscriptLine } from '../components'
import { useLang } from '../i18n'
import { useApi, type TranscriptData } from '../lib/api'
import { normalizeArabic } from '../lib/arabic'
import { formatDuration, formatNumber } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { langName } from './langName'
import { usePlayer } from './PlayerProvider'
import { activeIndex } from './sync'

const IDLE_MS = 5000

/** «النص» (spec §6.6): lines follow playback; auto-scroll only if the visitor hasn't scrolled in 5s, else a
 *  «العودة إلى موضع التشغيل» button; tap a line to seek; language toggle; search with count and next/previous. */
export function Transcript({ flashAt, scroller }: { flashAt?: number | null; scroller?: 'page' | 'panel' }) {
  const { t, lang: ui } = useLang()
  const p = usePlayer()
  const l = p.lecture!
  const langs = l.language_tracks.filter((x) => x.transcript).map((x) => x.code)
  const [lang, setLang] = useState(() => (p.captionLang && langs.includes(p.captionLang) ? p.captionLang : langs.includes('ar') ? 'ar' : langs[0]))
  // follow the caption language when a translated transcript exists
  useEffect(() => { if (p.captionLang && langs.includes(p.captionLang)) setLang(p.captionLang) }, [p.captionLang]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data, error, loading, retry } = useApi<TranscriptData>(lang ? `/api/lectures/${l.id}/transcript?lang=${lang}` : null)
  const showSkel = useDelayed(loading && !data)
  const segs = data?.lecture_id === l.id && data.language === lang ? data.segments : []

  const [follow, setFollow] = useState(true)
  const [query, setQuery] = useState('')
  const [hit, setHit] = useState(0)
  const [userScrolledAt, setUserScrolledAt] = useState(0)
  const [, tick] = useState(0)
  const list = useRef<HTMLOListElement>(null)
  const active = activeIndex(segs, p.current)

  const matches = useMemo(() => {
    const q = normalizeArabic(query)
    return q ? segs.flatMap((s, i) => (normalizeArabic(s.text).includes(q) ? [i] : [])) : []
  }, [segs, query])

  // manual scrolling (wheel / touch / keys) pauses auto-follow for 5s
  useEffect(() => {
    const mark = () => setUserScrolledAt(Date.now())
    const target: EventTarget = (scroller === 'panel' && list.current?.closest('[data-scroll]')) || window
    const evs = ['wheel', 'touchmove'] as const
    evs.forEach((e) => target.addEventListener(e, mark, { passive: true }))
    return () => evs.forEach((e) => target.removeEventListener(e, mark))
  }, [scroller])
  const idle = Date.now() - userScrolledAt > IDLE_MS
  // re-render when the 5s window ends so the follow resumes / the button hides
  useEffect(() => {
    if (idle) return
    const id = setTimeout(() => tick((n) => n + 1), IDLE_MS - (Date.now() - userScrolledAt) + 50)
    return () => clearTimeout(id)
  }, [userScrolledAt, idle])

  // the desktop panel scrolls itself (never the page); on mobile the page scrolls under the sticky player
  const scrollTo = (i: number, smooth = true) => {
    const el = list.current?.children[i] as HTMLElement | undefined
    if (!el) return
    const behavior = smooth && !document.documentElement.matches('[data-motion="reduce"]') ? 'smooth' : 'auto'
    const box = list.current?.closest<HTMLElement>('[data-scroll]')
    if (box) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior })
    else el.scrollIntoView({ block: 'center', behavior })
  }

  useEffect(() => {
    // only while the transcript is on screen (hidden tab panels have no layout)
    if (follow && idle && p.playing && active >= 0 && list.current?.offsetParent) scrollTo(active)
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  const flashIdx = flashAt != null ? activeIndex(segs, flashAt) : -1
  useEffect(() => { if (flashIdx >= 0) scrollTo(flashIdx, false) }, [flashIdx, segs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (dir: 1 | -1) => {
    if (!matches.length) return
    const n = (hit + dir + matches.length) % matches.length
    setHit(n)
    setUserScrolledAt(Date.now())
    scrollTo(matches[n])
  }

  const download = () => {
    const body = segs.map((s) => `[${formatDuration(s.start_ms / 1000)}] ${s.speaker_label ? `${s.speaker_label}: ` : ''}${s.text}`).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
    a.download = `tibyan-${l.id}-${lang}.txt`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (!langs.length) return <p className="py-4 text-body-sm text-text-secondary">{t('transcript.none')}</p>

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        {langs.length > 1 && (
          <SegmentedControl
            label={t('transcript.lang')}
            value={lang}
            onChange={setLang}
            options={langs.map((c) => ({ value: c, label: langName(c) }))}
            className="min-w-[200px] flex-1"
          />
        )}
        <Switch label={t('transcript.follow')} checked={follow} onChange={(e) => setFollow(e.target.checked)} />
      </div>
      <div className="flex items-center gap-1">
        <SearchField
          label={t('transcript.search')}
          placeholder={t('transcript.search')}
          clearLabel={t('shell.clearSearch')}
          onSearch={(q) => { setQuery(q); setHit(0) }}
          onSubmit={() => go(1)}
          className="min-w-0 flex-1"
        />
        {query && (
          <>
            <p role="status" className="shrink-0 px-1 text-caption text-text-secondary">
              {t('transcript.results', { count: matches.length, n: formatNumber(matches.length, ui) })}
            </p>
            <IconButton icon={ChevronUp} label={t('transcript.prev')} onClick={() => go(-1)} disabled={!matches.length} />
            <IconButton icon={ChevronDown} label={t('transcript.next')} onClick={() => go(1)} disabled={!matches.length} />
          </>
        )}
      </div>

      {error ? (
        <ErrorState title={t('transcript.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
      ) : loading && !segs.length ? (
        showSkel && <ContentSkeleton shape="table" label={t('common.loading')} />
      ) : (
        <>
          <ol ref={list} lang={lang} dir={['ar', 'ur'].includes(lang) ? 'rtl' : 'ltr'} className="divide-y divide-border-subtle">
            {segs.map((s, i) => (
              <TranscriptLine
                key={s.id}
                start={s.start_ms / 1000}
                speaker={s.speaker_label ?? undefined}
                text={s.text}
                lang={lang}
                current={i === active && p.started}
                flash={i === flashIdx}
                query={query}
                onSeek={(sec) => { p.seek(sec); if (!p.playing) p.play() }}
              />
            ))}
          </ol>
          {follow && !idle && p.playing && active >= 0 && (
            <div className="sticky bottom-[calc(var(--tabbar-h)+var(--miniplayer-h)+8px)] flex justify-center xl:bottom-4">
              <Button variant="tonal" size="sm" leadingIcon={LocateFixed} onClick={() => { setUserScrolledAt(0); scrollTo(active) }}>
                {t('transcript.backToPlayback')}
              </Button>
            </div>
          )}
          <Button variant="ghost" size="sm" leadingIcon={Download} onClick={download}>{t('transcript.download')}</Button>
        </>
      )}
    </div>
  )
}
