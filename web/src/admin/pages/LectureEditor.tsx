import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Check, Eye, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import {
  ArchMask, Button, Checkbox, ConfirmDialog, IconButton, PipelineStepper, Radio, Select, Switch, Tabs, TextArea, TextField, UploadDropzone,
  useToast, type PipelineStep, type UploadState,
} from '../../components'
import { useModal } from '../../components/Dialog'
import { formatDateParts } from '../../lib/format'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { Example, fmtTs, LectureBadge, Loaded, Page, parseTs, SaveIndicator, TrackBadge, useErrText, When, type SaveState } from '../ui'
import { actionText } from './Overview'
import type { Meta } from './Lectures'

type Seg = { id?: number; start_ms: number; end_ms: number; speaker_label: string | null; text: string; contains_quran_flag?: boolean }
type Media = { type: 'video' | 'audio' | 'poster'; source: 'youtube' | 'hls' | 'url'; url: string | null; youtube_id: string | null; duration_seconds: number | null }
type Zubda = { status: string; is_example: boolean; key_terms: string[]; reviewer: string | null; points: { text: string; start_ms: number }[] } | null
type Quiz = { status: string; is_example: boolean; questions: { text: string; source_start_ms: number; options: { text: string; is_correct: boolean }[] }[] } | null
type Clip = { id: number; start_ms: number; end_ms: number; title: string; published: boolean; is_example: boolean }
type Track = { code: string; native_name: string; overall: string; reviewer: string | null }
export type Lecture = {
  id: number; title: string; status: string; is_example: boolean; title_translations: Record<string, string>; sheikh_id: number | null
  place_id: number | null; scheduled_at: string | null; duration_seconds: number | null; kind: 'live' | 'recorded'; live_stream_url: string | null
  description: string | null; tags: string[]; topic_ids: number[]; media: Media[]; transcript: Seg[]; chapters: { start_ms: number; title: string }[]
  clips: Clip[]; zubda: Zubda; quiz: Quiz; tracks: Track[]; slots: { starts_at: string; ends_at: string }[]
  checklist: { key: string; ok: boolean }[]; history: { id: number; actor: string | null; action: string; created_at: string }[]; maajem_enabled: boolean
}

/** Saves with the «تم الحفظ / جارٍ الحفظ / تعذّر الحفظ» indicator and a toast for the error reason. */
function useSaver() {
  const toast = useToast()
  const err = useErrText()
  const [state, setState] = useState<SaveState>('idle')
  const [at, setAt] = useState<Date>()
  const [last, setLast] = useState<() => Promise<unknown>>()
  const run = async (fn: () => Promise<unknown>) => {
    setLast(() => fn)
    setState('saving')
    try { await fn(); setAt(new Date()); setState('saved'); return true } catch (e) { setState('error'); toast({ message: err(e) }); return false }
  }
  return { state, at, run, retry: () => last && void run(last) }
}

const SPEAKERS = ['الشيخ', 'المترجم', 'السائل']
const TRANSLATED = ['en', 'ur', 'id', 'tr', 'fr'] as const

/** "2025-01-02T18:30" in Makkah time ↔ ISO instant. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(`${v}:00+03:00`).toISOString() : null)

/** Timestamp input («12:34» / «1:02:03»); calls back with ms or null. */
function TsField({ label, ms, onChange, disabled }: { label: string; ms: number; onChange: (ms: number) => void; disabled?: boolean }) {
  const { t } = useAT()
  const [v, setV] = useState(fmtTs(ms))
  useEffect(() => setV(fmtTs(ms)), [ms])
  const bad = parseTs(v) === null
  return <TextField label={label} dir="ltr" inputMode="decimal" className="tabular" value={v} disabled={disabled} error={bad ? t('ed.badTs') : undefined}
    onChange={(e) => { setV(e.target.value); const x = parseTs(e.target.value); if (x !== null) onChange(x) }} />
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 rounded-lg border border-border-subtle bg-surface p-4"><h2 className="text-h3">{title}</h2>{children}</section>
}

/** A-04 Lecture editor: tabs + side column (pipeline, checklist/publish, schedule, languages, history, preview). */
export default function LectureEditor() {
  const { id } = useParams()
  const { t } = useAT()
  const q = useQ<Lecture>(id ? `/api/admin/lectures/${id}` : null)
  const meta = useQ<Meta>('/api/admin/meta')
  if (!id) return <Page title={t('lec.new')}>{meta.data ? <Details meta={meta.data} /> : null}</Page>
  return <Loaded q={q}>{(l) => <Editor l={l} meta={meta.data} reload={q.reload} />}</Loaded>
}

function Editor({ l, meta, reload }: { l: Lecture; meta?: Meta; reload: () => void }) {
  const { t, n, lang } = useAT()
  const { can } = useAuth()
  const [tab, setTab] = useState('details')
  const ro = !can('content_edit')
  const ok = (k: string) => !!l.checklist.find((c) => c.key === k)?.ok
  const done = [!!l.title && !!l.sheikh_id, ok('media'), ok('transcript'), ok('zubda'), ok('captions_ar'), l.status !== 'draft', l.status === 'published']
  const cur = done.findIndex((d) => !d)
  const stepKeys: AKey[] = ['step.details', 'step.media', 'step.transcript', 'step.zubda', 'step.languages', 'step.review', 'step.publish']
  const steps: PipelineStep[] = stepKeys.map((k, i) => ({ label: t(k), state: done[i] ? 'done' : i === cur ? 'current' : 'upcoming' }))
  const tabs = [
    { id: 'details', label: t('tab.details'), content: meta ? <Details l={l} meta={meta} ro={ro} onSaved={reload} /> : null },
    { id: 'media', label: t('tab.media'), content: <MediaTab l={l} ro={ro} onSaved={reload} /> },
    { id: 'transcript', label: t('tab.transcript'), content: <TranscriptTab l={l} ro={ro} onSaved={reload} /> },
    { id: 'zubda', label: t('tab.zubda'), content: <ZubdaTab l={l} ro={ro} onSaved={reload} /> },
    { id: 'chapters', label: t('tab.chapters'), content: <ChaptersTab l={l} ro={ro} onSaved={reload} /> },
    { id: 'clips', label: t('tab.clips'), content: <ClipsTab l={l} ro={ro} onSaved={reload} /> },
  ]
  return (
    <Page title={l.title} wide actions={<><LectureBadge status={l.status} /><Example on={l.is_example} /></>}>
      <Card title={t('ed.pipeline')}><PipelineStepper steps={steps} label={t('ed.pipeline')} lang={lang} /></Card>
      <div className="grid gap-6 2xl:grid-cols-12">
        <div className="min-w-0 2xl:col-span-8 2xl:order-1"><Tabs label={t('ed.sections')} items={tabs} value={tab} onChange={setTab} /></div>
        <aside aria-label={t('ed.side')} className="space-y-4 2xl:col-span-4 2xl:order-2">
          <PublishCard l={l} onDone={reload} />
          <Card title={t('ed.languages')}>
            {l.tracks.length ? (
              <ul className="space-y-2">{l.tracks.map((x) => (
                <li key={x.code} className="flex flex-wrap items-center justify-between gap-2">
                  {can('languages') ? <Link className="min-h-touch content-center text-link underline" to={`/admin/languages/${l.id}/${x.code}`}>{x.native_name} <bdi dir="ltr">({x.code})</bdi></Link> : <span>{x.native_name}</span>}
                  <TrackBadge status={x.overall} />
                </li>))}
              </ul>
            ) : <p className="text-body-sm text-text-secondary">{t('ed.noLanguages')}</p>}
            {can('languages') && meta && <AddLanguage l={l} meta={meta} />}
          </Card>
          <ScheduleCard l={l} ro={ro} onSaved={reload} />
          <Card title={t('ed.maajem')}><p className="text-body-sm">{l.maajem_enabled ? t('ed.maajemOn') : t('ed.maajemOff')}</p></Card>
          <Card title={t('ed.history')}>
            {l.history.length ? <ol className="space-y-2 text-body-sm">{l.history.map((h) => (
              <li key={h.id}><span className="font-semibold">{h.actor ?? t('ov.system')}</span> · {actionText(t, h.action)}<br /><span className="text-caption text-text-tertiary"><When iso={h.created_at} time /></span></li>
            ))}</ol> : <p className="text-body-sm text-text-secondary">—</p>}
            <p className="sr-only">{n(l.history.length)}</p>
          </Card>
        </aside>
      </div>
    </Page>
  )
}

function AddLanguage({ l, meta }: { l: Lecture; meta: Meta }) {
  const { t, lang } = useAT()
  const nav = useNavigate()
  const opts = meta.languages.filter((x) => x.enabled && x.usage.some((u) => u !== 'ui') && !l.tracks.some((tr) => tr.code === x.code))
  if (!opts.length) return null
  return (
    <Select label={t('ed.addLanguage')} value="" onChange={(e) => e.target.value && nav(`/admin/languages/${l.id}/${e.target.value}`)}>
      <option value="">—</option>
      {opts.map((x) => <option key={x.code} value={x.code}>{lang === 'en' ? x.english_name : x.native_name}</option>)}
    </Select>
  )
}

/** Review-before-publish: the checklist blocks «نشر» until complete (the API enforces it too). */
function PublishCard({ l, onDone }: { l: Lecture; onDone: () => void }) {
  const { t } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const [confirm, setConfirm] = useState(false)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const complete = l.checklist.every((c) => c.ok)
  const act = async (a: string) => {
    setBusy(true)
    try { await call('POST', `/api/admin/lectures/${l.id}/${a}`); toast({ message: t(`ed.done.${a}` as AKey) }); onDone() } catch (e) { toast({ message: err(e) }) } finally { setBusy(false); setConfirm(false) }
  }
  return (
    <Card title={t('ed.review')}>
      <ul className="space-y-1">
        {l.checklist.map((c) => (
          <li key={c.key} className="flex items-center gap-2 text-body-sm">
            {c.ok ? <Check size={18} className="text-success" aria-hidden="true" /> : <X size={18} className="text-error" aria-hidden="true" />}
            <span>{t(`chk.${c.key}` as AKey)}</span><span className="sr-only">{c.ok ? t('chk.ok') : t('chk.missing')}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {can('content_edit') && l.status === 'draft' && <Button variant="secondary" loading={busy} onClick={() => void act('submit-review')}>{t('lec.submit')}</Button>}
        {can('publish') && (l.status === 'draft' || l.status === 'in_review') && <Button onClick={() => setConfirm(true)}>{t('lec.publish')}</Button>}
        {can('publish') && l.status === 'published' && <Button variant="secondary" loading={busy} onClick={() => void act('restore')}>{t('ed.unpublish')}</Button>}
        {can('publish') && l.status === 'archived' && <Button variant="secondary" loading={busy} onClick={() => void act('restore')}>{t('ed.restore')}</Button>}
        {can('publish') && l.status !== 'archived' && <Button variant="ghost" loading={busy} onClick={() => void act('archive')}>{t('lec.archiveShort')}</Button>}
        <Button variant="ghost" leadingIcon={Eye} onClick={() => setPreview(true)}>{t('ed.preview')}</Button>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => (complete ? void act('publish') : setConfirm(false))} loading={busy}
        title={complete ? t('ed.publishQ', { title: l.title }) : t('ed.publishBlocked')} cancelLabel={t('cancel')}
        confirmLabel={complete ? t('lec.publish') : t('ok')}
        body={<ul className="space-y-1">{l.checklist.map((c) => <li key={c.key}>{c.ok ? '✓' : '✗'} {t(`chk.${c.key}` as AKey)}</li>)}</ul>} />
      <PreviewFrame open={preview} onClose={() => setPreview(false)} id={l.id} />
    </Card>
  )
}

/** «معاينة كزائر» in a 390px-wide frame. */
function PreviewFrame({ open, onClose, id }: { open: boolean; onClose: () => void; id: number }) {
  const { t } = useAT()
  const modal = useModal(open, onClose)
  return (
    <dialog {...modal} aria-label={t('ed.preview')} className="t-modal !m-auto w-[min(430px,100vw)] rounded-lg border-0 bg-surface p-0 text-text-primary shadow-3 open:flex open:flex-col">
      <div className="flex items-center gap-2 border-b border-border-subtle p-2 ps-4"><h2 className="flex-1 text-h3">{t('ed.preview')}</h2><IconButton icon={X} label={t('close')} onClick={onClose} tooltip={false} /></div>
      {open && <iframe title={t('ed.preview')} src={`/lecture/${id}?preview=1`} className="mx-auto h-[min(780px,80vh)] w-[390px] max-w-full border-0" />}
    </dialog>
  )
}

function ScheduleCard({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t } = useAT()
  const s = useSaver()
  const [slots, setSlots] = useState(l.slots.map((x) => ({ s: toLocal(x.starts_at), e: toLocal(x.ends_at) })))
  return (
    <Card title={t('ed.schedule')}>
      <p className="text-caption text-text-tertiary">{t('ed.makkahTime')}</p>
      {slots.map((x, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <TextField label={t('ed.starts')} type="datetime-local" dir="ltr" value={x.s} disabled={ro} onChange={(e) => setSlots(slots.map((y, j) => (j === i ? { ...y, s: e.target.value } : y)))} />
          <TextField label={t('ed.ends')} type="datetime-local" dir="ltr" value={x.e} disabled={ro} onChange={(e) => setSlots(slots.map((y, j) => (j === i ? { ...y, e: e.target.value } : y)))} />
          {!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => setSlots(slots.filter((_, j) => j !== i))} />}
        </div>
      ))}
      {!ro && <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" leadingIcon={Plus} onClick={() => setSlots([...slots, { s: '', e: '' }])}>{t('ed.addSlot')}</Button>
        <Button size="sm" disabled={slots.some((x) => !x.s || !x.e)} onClick={() => void s.run(() => call('PUT', `/api/admin/lectures/${l.id}/schedule`, slots.map((x) => ({ starts_at: fromLocal(x.s), ends_at: fromLocal(x.e) })))).then((ok) => ok && onSaved())}>{t('save')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </Card>
  )
}

/* ── البيانات ─────────────────────────────────────────────────────────── */

function Details({ l, meta, ro, onSaved }: { l?: Lecture; meta: Meta; ro?: boolean; onSaved?: () => void }) {
  const { t, lang } = useAT()
  const nav = useNavigate()
  const s = useSaver()
  const [f, setF] = useState(() => ({
    title_ar: l?.title ?? '', title_translations: { ...(l?.title_translations ?? {}) } as Record<string, string>, sheikh_id: l?.sheikh_id ?? null,
    place_id: l?.place_id ?? null, scheduled_at: toLocal(l?.scheduled_at ?? null), duration: l?.duration_seconds ? fmtTs(l.duration_seconds * 1000) : '',
    kind: l?.kind ?? 'recorded', live_stream_url: l?.live_stream_url ?? '', description: l?.description ?? '', tags: (l?.tags ?? []).join('، '),
    topic_ids: l?.topic_ids ?? [], is_example: l?.is_example ?? false,
  }))
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v })
  const dur = f.duration ? parseTs(f.duration) : 0
  const when = f.scheduled_at ? formatDateParts(new Date(`${f.scheduled_at}:00+03:00`), lang, true) : null
  const body = () => ({
    title_ar: f.title_ar, title_translations: f.title_translations, sheikh_id: f.sheikh_id, place_id: f.place_id, scheduled_at: fromLocal(f.scheduled_at),
    duration_seconds: dur ? Math.round(dur / 1000) : null, kind: f.kind, live_stream_url: f.live_stream_url || null, description: f.description || null,
    tags: f.tags.split(/[،,]/).map((x) => x.trim()).filter(Boolean), topic_ids: f.topic_ids, is_example: f.is_example,
  })
  const save = () => s.run(async () => {
    if (l) { await call('PATCH', `/api/admin/lectures/${l.id}`, body()); onSaved?.() }
    else { const r = await call<{ id: number }>('POST', '/api/admin/lectures', body()); nav(`/admin/lectures/${r.id}`, { replace: true }) }
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <fieldset disabled={ro} className="space-y-4">
        <TextField label={t('ed.titleAr')} lang="ar" dir="rtl" required value={f.title_ar} onChange={(e) => set('title_ar', e.target.value)} />
        <details className="rounded-md border border-border-subtle p-3">
          <summary className="min-h-touch cursor-pointer content-center text-body-sm font-semibold">{t('ed.titles')}</summary>
          <div className="grid gap-3 pt-2 md:grid-cols-2">
            {TRANSLATED.map((c) => <TextField key={c} label={t(`lang.${c}` as AKey)} lang={c} dir={c === 'ur' ? 'rtl' : 'ltr'} value={f.title_translations[c] ?? ''} onChange={(e) => set('title_translations', { ...f.title_translations, [c]: e.target.value })} />)}
          </div>
        </details>
        <div className="grid gap-3 md:grid-cols-2">
          <Select label={t('lec.sheikh')} value={f.sheikh_id ?? ''} onChange={(e) => set('sheikh_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">—</option>{meta.sheikhs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <Select label={t('lec.place')} value={f.place_id ?? ''} onChange={(e) => set('place_id', e.target.value ? Number(e.target.value) : null)}>
            <option value="">—</option>{meta.places.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <div className="space-y-1">
            <TextField label={t('ed.when')} type="datetime-local" dir="ltr" value={f.scheduled_at} onChange={(e) => set('scheduled_at', e.target.value)} helper={t('ed.makkahTime')} />
            {when && <p className="text-caption text-text-secondary">{when.hijri} · {when.gregorian} · {when.time}</p>}
          </div>
          <TextField label={t('ed.duration')} dir="ltr" placeholder="1:02:03" value={f.duration} onChange={(e) => set('duration', e.target.value)} error={dur === null ? t('ed.badTs') : undefined} />
          <Select label={t('ed.kind')} value={f.kind} onChange={(e) => set('kind', e.target.value as 'live' | 'recorded')}>
            <option value="recorded">{t('ed.recorded')}</option><option value="live">{t('ed.live')}</option>
          </Select>
          {f.kind === 'live' && <TextField label={t('ed.liveUrl')} type="url" dir="ltr" value={f.live_stream_url} onChange={(e) => set('live_stream_url', e.target.value)} />}
        </div>
        <fieldset className="space-y-1">
          <legend className="text-label">{t('lec.topic')}</legend>
          <div className="flex flex-wrap gap-x-4">{meta.topics.map((x) => <Checkbox key={x.id} label={lang === 'en' && x.name_en ? x.name_en : x.name} checked={f.topic_ids.includes(x.id)} onChange={(e) => set('topic_ids', e.target.checked ? [...f.topic_ids, x.id] : f.topic_ids.filter((y) => y !== x.id))} />)}</div>
        </fieldset>
        <TextField label={t('ed.tags')} value={f.tags} onChange={(e) => set('tags', e.target.value)} helper={t('ed.tagsHelp')} />
        <TextArea label={t('ed.description')} value={f.description} onChange={(e) => set('description', e.target.value)} />
        <Switch label={t('ed.isExample')} checked={f.is_example} onChange={(e) => set('is_example', e.target.checked)} />
      </fieldset>
      {!ro && <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] flex flex-wrap items-center gap-3 border-t border-border-subtle bg-canvas py-2 lg:bottom-0">
        <Button type="submit" disabled={!f.title_ar.trim() || dur === null}>{l ? t('save') : t('ed.create')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </form>
  )
}

/* ── الوسائط ──────────────────────────────────────────────────────────── */

function MediaTab({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t } = useAT()
  const s = useSaver()
  const [rows, setRows] = useState<Media[]>(l.media)
  const set = (i: number, p: Partial<Media>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const poster = rows.find((r) => r.type === 'poster' && r.url)?.url
  return (
    <div className="space-y-4">
      <p className="text-body-sm text-text-secondary">{t('media.note')}</p>
      {rows.map((r, i) => (
        <fieldset key={i} disabled={ro} className="grid items-end gap-3 rounded-md border border-border-subtle p-3 md:grid-cols-[1fr_1fr_2fr_auto]">
          <legend className="sr-only">{t('media.item', { n: String(i + 1) })}</legend>
          <Select label={t('media.type')} value={r.type} onChange={(e) => set(i, { type: e.target.value as Media['type'] })}>
            {(['video', 'audio', 'poster'] as const).map((x) => <option key={x} value={x}>{t(`media.${x}` as AKey)}</option>)}
          </Select>
          <Select label={t('media.source')} value={r.source} onChange={(e) => set(i, { source: e.target.value as Media['source'] })}>
            {(['youtube', 'hls', 'url'] as const).map((x) => <option key={x} value={x}>{t(`media.src.${x}` as AKey)}</option>)}
          </Select>
          <TextField label={r.source === 'youtube' ? t('media.youtube') : t('media.url')} type="url" dir="ltr" value={(r.source === 'youtube' ? r.youtube_id ?? r.url : r.url) ?? ''}
            onChange={(e) => set(i, r.source === 'youtube' ? { youtube_id: e.target.value, url: null } : { url: e.target.value })} />
          {!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => setRows(rows.filter((_, j) => j !== i))} />}
        </fieldset>
      ))}
      {poster && <div className="w-48"><p className="mb-1 text-caption text-text-tertiary">{t('media.posterPreview')}</p><ArchMask className="aspect-[4/5] bg-surface-sunken"><img src={poster} alt="" className="size-full object-cover" /></ArchMask></div>}
      {!ro && <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" leadingIcon={Plus} onClick={() => setRows([...rows, { type: 'video', source: 'url', url: '', youtube_id: null, duration_seconds: null }])}>{t('media.add')}</Button>
        <Button onClick={() => void s.run(() => call('PUT', `/api/admin/lectures/${l.id}/media`, rows)).then((ok) => ok && onSaved())}>{t('save')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </div>
  )
}

/* ── النص المفرّغ ──────────────────────────────────────────────────────── */

export function SpeakerField({ value, onChange, disabled }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  const { t } = useAT()
  const other = !!value && !SPEAKERS.includes(value)
  return (
    <Select label={t('seg.speaker')} value={other ? '__other' : value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value === '__other' ? value || t('seg.speakerOther') : e.target.value || null)}>
      <option value="">—</option>
      {SPEAKERS.map((x) => <option key={x} value={x}>{t(`spk.${SPEAKERS.indexOf(x)}` as AKey)}</option>)}
      {other && <option value="__other">{value}</option>}
    </Select>
  )
}

function TranscriptTab({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t, lang } = useAT()
  const s = useSaver()
  const err = useErrText()
  const [segs, setSegs] = useState<Seg[]>(l.transcript)
  const [up, setUp] = useState<UploadState>({ status: 'idle' })
  const [find, setFind] = useState('')
  const [repl, setRepl] = useState('')
  const set = (i: number, p: Partial<Seg>) => setSegs(segs.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const upload = async (files: FileList) => {
    const file = files[0]
    setUp({ status: 'uploading', fileName: file.name, progress: 50 })
    const fd = new FormData()
    fd.append('file', file)
    try {
      const out = await call<Seg[]>('POST', `/api/admin/lectures/${l.id}/transcript/import?lang=ar`, fd)
      setSegs(out)
      setUp({ status: 'done', fileName: file.name, sizeLabel: t('seg.imported', { n: new Intl.NumberFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en').format(out.length) }) })
      onSaved()
    } catch (e) { setUp({ status: 'error', fileName: file.name, message: err(e) }) }
  }
  const hits = find ? segs.filter((x) => x.text.includes(find)).length : 0
  return (
    <div className="space-y-4">
      {!ro && <UploadDropzone state={up} onFiles={(f) => void upload(f)} accept=".srt,.vtt,.txt" constraints={t('seg.constraints')} lang={lang}
        labels={{ drop: t('drop.drop'), choose: t('drop.choose'), retry: t('retry'), failed: t('drop.failed'), done: t('drop.done') }} onResume={() => setUp({ status: 'idle' })} />}
      {!ro && <div className="grid items-end gap-2 md:grid-cols-[1fr_1fr_auto]">
        <TextField label={t('seg.find')} value={find} onChange={(e) => setFind(e.target.value)} helper={find ? t('seg.hits', { n: String(hits) }) : undefined} />
        <TextField label={t('seg.replace')} value={repl} onChange={(e) => setRepl(e.target.value)} />
        <Button variant="secondary" disabled={!find || !hits} onClick={() => setSegs(segs.map((x) => ({ ...x, text: x.text.split(find).join(repl) })))}>{t('seg.replaceAll')}</Button>
      </div>}
      <SegmentList segs={segs} set={set} remove={(i) => setSegs(segs.filter((_, j) => j !== i))} ro={ro} />
      {!ro && <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" leadingIcon={Plus} onClick={() => { const last = segs[segs.length - 1]?.end_ms ?? 0; setSegs([...segs, { start_ms: last, end_ms: last + 5000, speaker_label: 'الشيخ', text: '' }]) }}>{t('seg.add')}</Button>
        <Button onClick={() => void s.run(async () => { setSegs(await call<Seg[]>('PUT', `/api/admin/lectures/${l.id}/transcript`, segs)); onSaved() })}>{t('save')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </div>
  )
}

const QURAN_HINT = /[﴿﴾]|قال\s+(الله\s+)?تعال[ىي]|قوله\s+تعال[ىي]|بسم\s+الله\s+الرحمن\s+الرحيم/

export function SegmentList({ segs, set, remove, ro }: { segs: Seg[]; set: (i: number, p: Partial<Seg>) => void; remove: (i: number) => void; ro: boolean }) {
  const { t } = useAT()
  if (!segs.length) return <p className="text-body-sm text-text-secondary">{t('seg.none')}</p>
  return (
    <ol className="space-y-3">
      {segs.map((x, i) => {
        const quran = x.contains_quran_flag || QURAN_HINT.test(x.text.replace(/[ً-ٰٟ]/g, ''))
        return (
          <li key={x.id ?? `n${i}`} className="space-y-2 rounded-md border border-border-subtle bg-surface p-3">
            <fieldset disabled={ro} className="grid items-end gap-2 md:grid-cols-[8rem_8rem_12rem_auto]">
              <legend className="sr-only">{t('seg.item', { n: String(i + 1) })}</legend>
              <TsField label={t('seg.start')} ms={x.start_ms} onChange={(v) => set(i, { start_ms: v })} />
              <TsField label={t('seg.end')} ms={x.end_ms} onChange={(v) => set(i, { end_ms: v })} />
              <SpeakerField value={x.speaker_label} onChange={(v) => set(i, { speaker_label: v })} />
              {!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => remove(i)} />}
            </fieldset>
            <TextArea label={t('seg.text')} lang="ar" dir="rtl" value={x.text} readOnly={ro} onChange={(e) => set(i, { text: e.target.value })} className="min-h-16" />
            {quran && <p className="flex items-center gap-2 text-caption text-warning"><TriangleAlert size={16} aria-hidden="true" />{t('seg.quran')}</p>}
            {x.end_ms <= x.start_ms && <p className="text-caption text-error">{t('seg.badRange')}</p>}
          </li>
        )
      })}
    </ol>
  )
}

/* ── الزبدة + الاختبار ─────────────────────────────────────────────────── */

function StatusSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { t } = useAT()
  const { can } = useAuth()
  return (
    <Select label={t('zb.status')} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {['draft', 'reviewed', ...(can('publish') || value === 'published' ? ['published'] : [])].map((x) => <option key={x} value={x}>{t(`zs.${x}` as AKey)}</option>)}
    </Select>
  )
}

function Reorder({ i, len, move, ro }: { i: number; len: number; move: (from: number, to: number) => void; ro: boolean }) {
  const { t } = useAT()
  if (ro) return null
  return <span className="flex"><IconButton icon={ArrowUp} label={t('up')} disabled={i === 0} onClick={() => move(i, i - 1)} /><IconButton icon={ArrowDown} label={t('down')} disabled={i === len - 1} onClick={() => move(i, i + 1)} /></span>
}
const moved = <T,>(xs: T[], a: number, b: number) => { const c = [...xs]; const [x] = c.splice(a, 1); c.splice(b, 0, x); return c }

function ZubdaTab({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t, n } = useAT()
  const s = useSaver()
  const z = l.zubda
  const [status, setStatus] = useState(z?.status ?? 'draft')
  const [points, setPoints] = useState(z?.points ?? [])
  const [terms, setTerms] = useState((z?.key_terms ?? []).join('، '))
  const [example, setExample] = useState(z?.is_example ?? false)
  const set = (i: number, p: Partial<(typeof points)[0]>) => setPoints(points.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-h3">{t('tab.zubda')}</h3>
        <p className="text-body-sm text-text-secondary">{t('zb.rules', { min: n(3), max: n(7) })}{z?.reviewer && ` · ${t('zb.reviewer', { name: z.reviewer })}`}</p>
        <ol className="space-y-3">
          {points.map((p, i) => (
            <li key={i} className="grid items-end gap-2 rounded-md border border-border-subtle p-3 md:grid-cols-[1fr_8rem_auto]">
              <TextArea label={t('zb.point', { n: n(i + 1) })} value={p.text} readOnly={ro} onChange={(e) => set(i, { text: e.target.value })} className="min-h-16" />
              <TsField label={t('zb.ts')} ms={p.start_ms} disabled={ro} onChange={(v) => set(i, { start_ms: v })} />
              <span className="flex"><Reorder i={i} len={points.length} move={(a, b) => setPoints(moved(points, a, b))} ro={ro} />{!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => setPoints(points.filter((_, j) => j !== i))} />}</span>
            </li>
          ))}
        </ol>
        {!ro && points.length < 7 && <Button variant="ghost" leadingIcon={Plus} onClick={() => setPoints([...points, { text: '', start_ms: 0 }])}>{t('zb.add')}</Button>}
        <fieldset disabled={ro} className="grid gap-3 md:grid-cols-2">
          <TextField label={t('zb.terms')} value={terms} onChange={(e) => setTerms(e.target.value)} helper={t('ed.tagsHelp')} />
          <StatusSelect value={status} onChange={setStatus} />
          <Switch label={t('ed.isExample')} checked={example} onChange={(e) => setExample(e.target.checked)} />
        </fieldset>
        {!ro && <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void s.run(() => call('PUT', `/api/admin/lectures/${l.id}/zubda`, { status, points, key_terms: terms.split(/[،,]/).map((x) => x.trim()).filter(Boolean), is_example: example })).then((ok) => ok && onSaved())}>{t('save')}</Button>
          <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
        </div>}
      </section>
      <QuizSection l={l} ro={ro} onSaved={onSaved} />
    </div>
  )
}

function QuizSection({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t, n } = useAT()
  const s = useSaver()
  const [status, setStatus] = useState(l.quiz?.status ?? 'draft')
  const [qs, setQs] = useState(l.quiz?.questions ?? [])
  const [example, setExample] = useState(l.quiz?.is_example ?? false)
  const set = (i: number, p: Partial<(typeof qs)[0]>) => setQs(qs.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <section className="space-y-3 border-t border-border-subtle pt-4">
      <h3 className="text-h3">{t('quiz.title')}</h3>
      <p className="text-body-sm text-text-secondary">{t('quiz.rules', { min: n(3), max: n(5) })}</p>
      <ol className="space-y-3">
        {qs.map((q, i) => (
          <li key={i} className="space-y-2 rounded-md border border-border-subtle p-3">
            <div className="grid items-end gap-2 md:grid-cols-[1fr_8rem_auto]">
              <TextArea label={t('quiz.q', { n: n(i + 1) })} value={q.text} readOnly={ro} onChange={(e) => set(i, { text: e.target.value })} className="min-h-16" />
              <TsField label={t('zb.ts')} ms={q.source_start_ms} disabled={ro} onChange={(v) => set(i, { source_start_ms: v })} />
              {!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => setQs(qs.filter((_, j) => j !== i))} />}
            </div>
            <fieldset disabled={ro} className="space-y-2">
              <legend className="text-label">{t('quiz.options')}</legend>
              {q.options.map((o, j) => (
                <div key={j} className="grid grid-cols-[auto_1fr_auto] items-end gap-2">
                  <Radio name={`q${i}`} label={<span className="sr-only">{t('quiz.correct')}</span>} checked={o.is_correct} onChange={() => set(i, { options: q.options.map((x, k) => ({ ...x, is_correct: k === j })) })} />
                  <TextField label={t('quiz.option', { n: n(j + 1) })} value={o.text} onChange={(e) => set(i, { options: q.options.map((x, k) => (k === j ? { ...x, text: e.target.value } : x)) })} />
                  {!ro && q.options.length > 2 && <IconButton icon={Trash2} label={t('remove')} onClick={() => set(i, { options: q.options.filter((_, k) => k !== j) })} />}
                </div>
              ))}
              {!ro && q.options.length < 6 && <Button size="sm" variant="ghost" leadingIcon={Plus} onClick={() => set(i, { options: [...q.options, { text: '', is_correct: false }] })}>{t('quiz.addOption')}</Button>}
            </fieldset>
          </li>
        ))}
      </ol>
      {!ro && qs.length < 5 && <Button variant="ghost" leadingIcon={Plus} onClick={() => setQs([...qs, { text: '', source_start_ms: 0, options: [{ text: '', is_correct: true }, { text: '', is_correct: false }] }])}>{t('quiz.add')}</Button>}
      <fieldset disabled={ro} className="grid gap-3 md:grid-cols-2">
        <StatusSelect value={status} onChange={setStatus} />
        <Switch label={t('ed.isExample')} checked={example} onChange={(e) => setExample(e.target.checked)} />
      </fieldset>
      {!ro && <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void s.run(() => call('PUT', `/api/admin/lectures/${l.id}/quiz`, { status, questions: qs, is_example: example })).then((ok) => ok && onSaved())}>{t('save')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </section>
  )
}

/* ── المحتويات / المقاطع ──────────────────────────────────────────────── */

function ChaptersTab({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t, n } = useAT()
  const s = useSaver()
  const [rows, setRows] = useState(l.chapters.map((c) => ({ start_ms: c.start_ms, title: c.title })))
  return (
    <div className="space-y-3">
      {!rows.length && <p className="text-body-sm text-text-secondary">{t('ch.none')}</p>}
      <ol className="space-y-2">
        {rows.map((c, i) => (
          <li key={i} className="grid items-end gap-2 md:grid-cols-[8rem_1fr_auto]">
            <TsField label={t('seg.start')} ms={c.start_ms} disabled={ro} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, start_ms: v } : x)))} />
            <TextField label={t('ch.title', { n: n(i + 1) })} value={c.title} disabled={ro} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
            <span className="flex"><Reorder i={i} len={rows.length} move={(a, b) => setRows(moved(rows, a, b))} ro={ro} />{!ro && <IconButton icon={Trash2} label={t('remove')} onClick={() => setRows(rows.filter((_, j) => j !== i))} />}</span>
          </li>
        ))}
      </ol>
      {!ro && <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" leadingIcon={Plus} onClick={() => setRows([...rows, { start_ms: 0, title: '' }])}>{t('ch.add')}</Button>
        <Button disabled={rows.some((r) => !r.title.trim())} onClick={() => void s.run(() => call('PUT', `/api/admin/lectures/${l.id}/chapters`, rows)).then((ok) => ok && onSaved())}>{t('save')}</Button>
        <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
      </div>}
    </div>
  )
}

function ClipsTab({ l, ro, onSaved }: { l: Lecture; ro: boolean; onSaved: () => void }) {
  const { t } = useAT()
  const [adding, setAdding] = useState(false)
  return (
    <div className="space-y-3">
      <p className="text-body-sm text-text-secondary">{t('clip.rules')}</p>
      {!l.clips.length && !adding && <p className="text-body-sm text-text-secondary">{t('clip.none')}</p>}
      <ul className="space-y-3">{l.clips.map((c) => <li key={c.id}><ClipRow l={l} c={c} ro={ro} onSaved={onSaved} /></li>)}</ul>
      {adding && <ClipRow l={l} ro={ro} onSaved={() => { setAdding(false); onSaved() }} />}
      {!ro && !adding && <Button variant="ghost" leadingIcon={Plus} onClick={() => setAdding(true)}>{t('clip.add')}</Button>}
    </div>
  )
}

function ClipRow({ l, c, ro, onSaved }: { l: Lecture; c?: Clip; ro: boolean; onSaved: () => void }) {
  const { t } = useAT()
  const s = useSaver()
  const [f, setF] = useState({ start_ms: c?.start_ms ?? 0, end_ms: c?.end_ms ?? 30000, title: c?.title ?? '', published: c?.published ?? false })
  const len = useMemo(() => Math.round((f.end_ms - f.start_ms) / 1000), [f])
  return (
    <fieldset disabled={ro} className="space-y-2 rounded-md border border-border-subtle p-3">
      <legend className="sr-only">{f.title || t('clip.add')}</legend>
      <div className="grid items-end gap-2 md:grid-cols-[8rem_8rem_1fr]">
        <TsField label={t('seg.start')} ms={f.start_ms} onChange={(v) => setF({ ...f, start_ms: v })} />
        <TsField label={t('seg.end')} ms={f.end_ms} onChange={(v) => setF({ ...f, end_ms: v })} />
        <TextField label={t('clip.title')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Switch label={t('clip.published')} checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} />
        <span className="text-caption text-text-tertiary">{t('clip.length', { s: String(len) })}</span>
        <Example on={c?.is_example} />
        {!ro && <>
          <Button size="sm" disabled={!f.title.trim()} onClick={() => void s.run(() => (c ? call('PATCH', `/api/admin/lectures/${l.id}/clips/${c.id}`, f) : call('POST', `/api/admin/lectures/${l.id}/clips`, f))).then((ok) => ok && onSaved())}>{t('save')}</Button>
          {c && <Button size="sm" variant="ghost" onClick={() => void s.run(() => call('DELETE', `/api/admin/lectures/${l.id}/clips/${c.id}`)).then((ok) => ok && onSaved())}>{t('remove')}</Button>}
          <SaveIndicator state={s.state} at={s.at} onRetry={s.retry} />
        </>}
      </div>
    </fieldset>
  )
}
