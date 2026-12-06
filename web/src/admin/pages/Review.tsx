import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import { Button, ConfirmDialog, Slider, TextArea, TextField, useToast } from '../../components'
import { cx } from '../../lib/cx'
import { formatNumber } from '../../lib/format'
import { call, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { Loaded, Page, SaveIndicator, TrackBadge, Ts, useErrText, type SaveState } from '../ui'
import { SpeakerField } from './LectureEditor'
import { segmentWarnings } from '../logic'

type Seg = { id?: number; start_ms: number; end_ms: number; speaker_label: string | null; text: string; contains_quran_flag?: boolean }
type Detail = {
  lecture_id: number; lecture_title: string; code: string; native_name: string; overall: string; reviewer: string | null; direction: 'rtl' | 'ltr'
  duration_seconds: number | null; media: { type: string; source: string; url: string | null; youtube_id: string | null }[]
  arabic: Seg[]; segments: Seg[]; dubbing: { url: string; offset_ms: number; status: string } | null
}

/** A-06 Review editor: Arabic | translation side by side, segment timeline, dubbing offset; J/K, Space, Ctrl/⌘+Enter. */
export default function Review() {
  const { lectureId, lang: code } = useParams()
  const q = useQ<Detail>(`/api/admin/language-tracks/${lectureId}/${code}`)
  const { t } = useAT()
  // a language with no row yet: create it (one row per lecture × language), then load
  const [made, setMade] = useState(false)
  useEffect(() => {
    if (q.error?.status === 404 && !made) { setMade(true); void call('PATCH', `/api/admin/language-tracks/${lectureId}/${code}`, {}).then(q.reload, () => {}) }
  }, [q.error, made, lectureId, code, q.reload])
  if (q.error?.status === 404 && !made) return <Page title={t('nav.languages')}>{null}</Page>
  return <Loaded q={q}>{(d) => <Editor d={d} reload={q.reload} />}</Loaded>
}

function Editor({ d, reload }: { d: Detail; reload: () => void }) {
  const { t, lang } = useAT()
  const toast = useToast()
  const err = useErrText()
  const isAr = d.code === 'ar'
  const [segs, setSegs] = useState<Seg[]>(isAr ? d.arabic : d.segments)
  const [active, setActive] = useState(0)
  const [save, setSave] = useState<SaveState>('idle')
  const [savedAt, setSavedAt] = useState<Date>()
  const [ret, setRet] = useState(false)
  const [note, setNote] = useState('')
  const [dubUrl, setDubUrl] = useState(d.dubbing?.url ?? '')
  const [offset, setOffset] = useState(d.dubbing?.offset_ms ?? 0)
  const video = useRef<HTMLVideoElement>(null)
  const rows = useRef<(HTMLLIElement | null)[]>([])
  const media = d.media.find((m) => m.type === 'video' || m.type === 'audio')
  const latin = d.direction === 'ltr'
  const warns = segmentWarnings(segs, latin)
  const total = Math.max(d.duration_seconds ?? 0, ...segs.map((s) => s.end_ms / 1000), ...d.arabic.map((s) => s.end_ms / 1000), 1) * 1000

  const seek = useCallback((i: number, play = false) => {
    setActive(i)
    const s = segs[i]
    if (s && video.current) { video.current.currentTime = s.start_ms / 1000; if (play) void video.current.play() }
    rows.current[i]?.scrollIntoView({ block: 'nearest' })
  }, [segs])

  const doSave = async () => {
    setSave('saving')
    try {
      await call('PATCH', `/api/admin/language-tracks/${d.lecture_id}/${d.code}`, { segments: segs })
      setSave('saved'); setSavedAt(new Date()); reload()
      return true
    } catch (e) { setSave('error'); toast({ message: err(e) }); return false }
  }
  const act = async (a: 'approve' | 'return' | 'publish') => {
    try { await call('POST', `/api/admin/language-tracks/${d.lecture_id}/${d.code}/${a}`, a === 'return' ? { note } : undefined); toast({ message: t(`rv.done.${a}`) }); setRet(false); setNote(''); reload() } catch (e) { toast({ message: err(e) }) }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void act('approve'); return }
      if (typing) return
      if (e.key === 'j' || e.key === 'J') { e.preventDefault(); seek(Math.max(0, active - 1)) }
      else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); seek(Math.min(segs.length - 1, active + 1)) }
      else if (e.key === ' ' && video.current) { e.preventDefault(); seek(active, true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // re-bound each render so it sees current state

  const arabicFor = (s: Seg) => d.arabic.find((a) => a.start_ms < s.end_ms && a.end_ms > s.start_ms)
  const seconds = (ms: number) => formatNumber(Math.round(Math.abs(ms) / 100) / 10, lang)

  return (
    <Page wide title={`${d.lecture_title} · ${d.native_name}`} actions={<>
      <TrackBadge status={d.overall} />
      <span className="text-body-sm text-text-secondary">{t('lq.reviewer')}: {d.reviewer ?? '—'}</span>
      <Button variant="secondary" onClick={() => void doSave()}>{t('save')}</Button>
      <Button onClick={() => void act('approve')} aria-keyshortcuts="Control+Enter Meta+Enter">{t('rv.approve')}</Button>
      <Button variant="secondary" onClick={() => setRet(true)}>{t('rv.return')}</Button>
      {d.overall === 'approved' && <Button variant="secondary" onClick={() => void act('publish')}>{t('rv.publish')}</Button>}
      <SaveIndicator state={save} at={savedAt} onRetry={() => void doSave()} />
    </>}>
      <p className="text-caption text-text-tertiary">{t('rv.keys')}</p>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-2 xl:col-span-2">
          {media?.source === 'url' && media.url ? <video ref={video} src={media.url} controls className="aspect-video max-h-[360px] w-full rounded-md bg-surface-sunken" />
            : media?.source === 'youtube' && media.youtube_id ? <iframe title={d.lecture_title} className="aspect-video max-h-[360px] w-full rounded-md" src={`https://www.youtube-nocookie.com/embed/${media.youtube_id}?start=${Math.floor((segs[active]?.start_ms ?? 0) / 1000)}`} allow="encrypted-media" />
            : <p className="rounded-md bg-surface-sunken p-4 text-body-sm text-text-secondary">{t('rv.noMedia')}</p>}
          {/* segment timeline (boundaries over the lecture length); tap a block to select and seek */}
          <ol aria-label={t('rv.timeline')} className="relative h-8 rounded-sm bg-surface-sunken" dir="ltr">
            {segs.map((s, i) => (
              <li key={i} className="absolute inset-y-1" style={{ left: `${(s.start_ms / total) * 100}%`, width: `${Math.max(0.4, ((s.end_ms - s.start_ms) / total) * 100)}%` }}>
                <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => seek(i)} className={cx('size-full rounded-[2px] border-x border-canvas', i === active ? 'bg-primary' : warns[i].length ? 'bg-warning' : 'bg-border-strong')} />
              </li>
            ))}
          </ol>
        </div>

        <ol className="space-y-2 xl:col-span-2">
          {segs.map((s, i) => {
            const ar = !isAr ? arabicFor(s) : undefined
            return (
              <li key={i} ref={(el) => { rows.current[i] = el }} onFocusCapture={() => setActive(i)}
                className={cx('grid gap-3 rounded-md border p-3 xl:grid-cols-2', i === active ? 'border-primary bg-surface-tint' : 'border-border-subtle bg-surface')}>
                <div className="space-y-1">
                  <button type="button" onClick={() => seek(i)} className="t-layer inline-flex min-h-touch items-center gap-2 rounded-xs px-2 text-caption text-text-secondary">
                    <Ts ms={s.start_ms} /> – <Ts ms={s.end_ms} /> · {s.speaker_label ?? '—'}
                  </button>
                  {isAr ? <SpeakerField value={s.speaker_label} onChange={(v) => setSegs(segs.map((x, j) => (j === i ? { ...x, speaker_label: v } : x)))} />
                    : <p lang="ar" dir="rtl" className="text-body">{ar?.text ?? <span className="text-text-tertiary">{t('rv.noArabic')}</span>}</p>}
                </div>
                <div className="space-y-1">
                  <TextArea label={isAr ? t('seg.text') : t('rv.translation', { lang: d.native_name })} lang={d.code} dir={d.direction} value={s.text} className="min-h-16"
                    onChange={(e) => setSegs(segs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  {warns[i].map((w) => <p key={w} className="flex items-center gap-1 text-caption text-warning"><TriangleAlert size={16} aria-hidden="true" />{t(`rv.w.${w}` as AKey)}</p>)}
                  {(s.contains_quran_flag) && <p className="flex items-center gap-1 text-caption text-warning"><TriangleAlert size={16} aria-hidden="true" />{t('seg.quran')}</p>}
                </div>
              </li>
            )
          })}
        </ol>
        {!segs.length && (
          <div className="space-y-2 xl:col-span-2">
            <p className="text-body-sm text-text-secondary">{t('seg.none')}</p>
            {!isAr && d.arabic.length > 0 && <Button variant="secondary" onClick={() => setSegs(d.arabic.map((a) => ({ start_ms: a.start_ms, end_ms: a.end_ms, speaker_label: a.speaker_label, text: '' })))}>{t('rv.copyTimings')}</Button>}
          </div>
        )}
      </div>

      {!isAr && (
        <section aria-labelledby="dub" className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4">
          <h2 id="dub" className="text-h3">{t('rv.dubbing')}</h2>
          <TextField label={t('rv.dubUrl')} type="url" dir="ltr" value={dubUrl} onChange={(e) => setDubUrl(e.target.value)} />
          {dubUrl && <audio src={dubUrl} controls className="w-full" />}
          <Slider label={t('rv.offset')} value={offset} min={-3000} max={3000} step={50} onChange={setOffset} format={(v) => t('rv.ms', { n: formatNumber(v, lang) })} />
          {Math.abs(offset) >= 500 && <p className="flex items-center gap-1 text-caption text-warning"><TriangleAlert size={16} aria-hidden="true" />{t(offset > 0 ? 'rv.late' : 'rv.early', { s: seconds(offset) })}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!dubUrl} onClick={async () => { try { await call('PUT', `/api/admin/language-tracks/${d.lecture_id}/${d.code}/dubbing`, { url: dubUrl, offset_ms: offset }); toast({ message: t('save.done') }); reload() } catch (e) { toast({ message: err(e) }) } }}>{t('save')}</Button>
            <Button variant="ghost" onClick={() => window.open(`/lecture/${d.lecture_id}?preview=1`, '_blank', 'noopener')}>{t('ed.preview')}</Button>
          </div>
        </section>
      )}

      <ConfirmDialog open={ret} onClose={() => setRet(false)} onConfirm={() => void act('return')} title={t('rv.return')} confirmLabel={t('rv.return')} cancelLabel={t('cancel')}
        body={<TextArea label={t('rv.note')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />} />
    </Page>
  )
}
