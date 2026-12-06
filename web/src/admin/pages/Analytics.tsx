import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, FileText, Info } from 'lucide-react'
import { Banner, BarChart, Button, ChartCard, ChartLegend, ColumnChart, ContentSkeleton, EmptyState, Heatmap, LineChart, RemovableChip, Select, TextArea, TextField, useToast, type ChartLabels, type ChartTable } from '../../components'
import { Checkbox } from '../../components'
import { formatDateParts, formatGregorian, localDigits, makkahStart } from '../../lib/format'
import { call, useAuth, useQ } from '../api'
import { apiQuery, changePct, readFilters, SCOPE_KEYS, type Filters, type Period, PERIODS, type Source } from '../analyticsLogic'
import { useAT, type AKey } from '../i18n'
import { Example, Page, SaveIndicator, Unauthorized, useErrText, type SaveState } from '../ui'
import type { Meta } from './Lectures'
import { ANALYTICS_TABS, SubNav } from '../dash'

export type Kpi = { value: number | null; prior: number | null; source: Source; fresh?: string | null; example: boolean; by_source?: Record<string, number>; answered?: number; total?: number }
export type LectureRow = { id: number; title: string; title_en: string | null; sheikh: string | null; sheikh_en: string | null; place: string | null; date: string | null; attendance: number; prior: number | null; sources: Source[]; example: boolean }
export type TopicRow = { id: number; name: string; name_en: string | null; attendance: number; prior: number | null }
export type QuestionRow = { question: string; lang: string; count: number; prior: number | null; topic: string | null; topic_en: string | null; status: string | null; linked_lecture: string | null; example: boolean }
export type LangRow = { code: string; name: string; name_en: string; captions: number; dubbing: number; prior: { captions: number; dubbing: number } | null; example: boolean }
export type Data = {
  range: { period: string; start: string; end: string; days: number; compare: boolean; prior_start: string | null; prior_end: string | null }
  filters: Record<string, string | number | null>
  kpis: { lectures: Kpi; attendance: Kpi; questions: Kpi; languages: Kpi; answer_rate: Kpi } | null
  top_lectures: LectureRow[] | null
  top_topics: TopicRow[] | null
  top_questions: QuestionRow[] | null
  unanswered: QuestionRow[] | null
  languages: LangRow[] | null
  trend: { bucket_days: number; points: { date: string; attendance: number; prior: number | null; answered: number; unanswered: number }[] } | null
  heatmap: { values: number[][]; source: Source; example: boolean } | null
  errors: string[]
  example: boolean
  empty: boolean
  partial: string[]
  generated_at: string
  notes?: { text: string; updated_at: string | null; author: string | null }
  recipient?: string | null
}

/** Shared by A-08 and A-09: URL filters → API data (one request; each section can fail on its own: `errors`). */
export function useAnalytics(path: '' | '/report') {
  const [sp, setSp] = useSearchParams()
  const f = readFilters(sp)
  const qs = apiQuery(f)
  const q = useQ<Data>(qs ? `/api/admin/analytics${path}?${qs}` : null)
  const set = (patch: Partial<Record<keyof Filters, string | boolean>>) => {
    const n = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(patch)) { if (v === '' || v === false || v === undefined) n.delete(k); else n.set(k, v === true ? '1' : String(v)) }
    if (n.get('period') && n.get('period') !== 'custom') { n.delete('start'); n.delete('end') }
    if (n.get('period') === '30d') n.delete('period') // default stays out of the URL
    setSp(n, { replace: true })
  }
  return { f, qs, q, sp, set }
}

/** UI helpers shared by the dashboard and the report. */
export function useFmt() {
  const { t, n, lang } = useAT()
  const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v))}${lang === 'ar' ? '٪' : '%'}`
  const day = (key: string) => makkahStart(key, true)
  const range = (a: string, b: string) => {
    const [x, y] = [formatDateParts(day(a), lang, false), formatDateParts(day(b), lang, false)]
    return { hijri: `${x.hijri} – ${y.hijri}`, gregorian: `${x.gregorian} – ${y.gregorian}` }
  }
  const stamp = (iso: string) => { const p = formatDateParts(new Date(iso), lang, false); return `${p.time}${lang === 'ar' ? '،' : ','} ${p.gregorian}` }
  const fresh = (iso?: string | null) => (iso ? t('an.fresh', { d: stamp(iso) }) : t('an.noFresh'))
  const sourceName = (k: Kpi) => {
    const parts = k.source === 'mixed' && k.by_source ? ` (${Object.entries(k.by_source).map(([s, v]) => `${t(`an.src.${s}` as AKey)} ${n(v)}`).join(lang === 'ar' ? '، ' : ', ')})` : ''
    return t(`an.src.${k.source}` as AKey) + parts
  }
  const source = (k: Kpi) => t('an.source', { s: sourceName(k) })
  const title = (r: LectureRow) => (lang === 'en' && r.title_en) || r.title
  const topicName = (r: { name: string; name_en: string | null }) => (lang === 'en' && r.name_en) || r.name
  const qTopic = (r: QuestionRow) => (lang === 'en' && r.topic_en) || r.topic
  return { t, n, lang, pct, range, stamp, fresh, source, sourceName, title, topicName, qTopic, day }
}

export const KPI_KEYS = ['lectures', 'attendance', 'questions', 'languages'] as const

/** Change vs prior: sign + arrow (never colour alone); positive = success, negative = live/coral. */
export function Change({ cur, prior }: { cur: number; prior: number | null }) {
  const { t, pct } = useFmt()
  const c = changePct(cur, prior)
  if (c === null) return <span className="text-caption text-text-tertiary">{prior === null ? '' : t('an.noCompare')}</span>
  const Arrow = c < 0 ? ArrowDown : ArrowUp
  return <span className={`tabular inline-flex items-center gap-1 text-caption font-semibold ${c < 0 ? 'text-live-text' : c > 0 ? 'text-success' : 'text-text-secondary'}`}><Arrow size={14} aria-hidden="true" />{pct(c)}</span>
}

function KpiCard({ k, name, extra }: { k: Kpi; name: (typeof KPI_KEYS)[number]; extra?: ReactNode }) {
  const { t, n, source, fresh } = useFmt()
  return (
    <li className="relative space-y-1.5 rounded-lg bg-surface p-4 shadow-0">
      <div className="flex items-start justify-between gap-2">
        <p className="text-body-sm text-text-secondary">{t(`an.k.${name}` as AKey)}</p>
        <Example on={k.example} />
      </div>
      <p className="tabular text-admin-kpi">{n(k.value ?? 0)}</p>
      <div className="min-h-5"><Change cur={k.value ?? 0} prior={k.prior} /></div>
      {extra}
      <p className="text-caption text-text-tertiary">{source(k)}</p>
      <p className="text-caption text-text-tertiary">{fresh(k.fresh)}</p>
    </li>
  )
}

export function Kpis({ d }: { d: Data['kpis'] & {} }) {
  const { t, n, lang } = useFmt()
  const r = d.answer_rate
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {KPI_KEYS.map((name) => (
        <KpiCard key={name} k={d[name]} name={name} extra={name === 'questions' && r.value !== null && (
          <p className="text-caption text-text-secondary" title={t('an.k.rateHelp')}>
            {t('an.k.rate')}: <span className="tabular font-semibold">{n(Math.round(r.value * 100))}{lang === 'ar' ? '٪' : '%'}</span>
            <span className="sr-only"> — {t('an.k.rateHelp')}</span>
          </p>
        )} />
      ))}
    </ul>
  )
}

/** Weekday names (Sunday first) from a known Sunday. */
export const weekdays = (lang: 'ar' | 'en') => [...Array(7)].map((_, i) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 2, 1 + i))))

function useNarrow() {
  const mq = '(max-width: 767px)'
  const [v, set] = useState(() => matchMedia(mq).matches)
  useEffect(() => { const m = matchMedia(mq); const on = () => set(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on) }, [])
  return v
}

function Ranked({ title, rows, unanswered, compare, onNote, canMaajem }: { title: string; rows: QuestionRow[] | null; unanswered?: boolean; compare: boolean; onNote?: (q: QuestionRow) => void; canMaajem: boolean }) {
  const { t, n, qTopic } = useFmt()
  return (
    <section aria-label={title} className="min-w-0 space-y-3 rounded-lg bg-surface p-4 shadow-0">
      <h3 className="text-h3">{title}</h3>
      {rows === null ? <p role="alert" className="text-body-sm text-error">{t('an.widgetErr')}</p>
        : !rows.length ? <p className="py-4 text-body-sm text-text-secondary">{t('an.noQuestions')}</p>
        : (
          <ol className="divide-y divide-border-subtle">
            {rows.map((r, i) => (
              <li key={i} className="space-y-1.5 py-3">
                <div className="flex items-start gap-3">
                  <span className="tabular w-6 shrink-0 text-body-sm text-text-tertiary">{n(i + 1)}</span>
                  <p lang={r.lang} dir="auto" className="min-w-0 flex-1 text-body">{r.question}</p>
                  <span className="tabular shrink-0 text-body font-semibold">{n(r.count)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ps-9 text-caption">
                  {qTopic(r) && <span className="rounded-pill bg-surface-sunken px-2 py-0.5 text-text-secondary">{qTopic(r)}</span>}
                  {compare && <Change cur={r.count} prior={r.prior} />}
                  {unanswered && <span className="text-text-secondary">{t(`an.st.${r.status ?? 'open'}` as AKey)}{r.linked_lecture ? ` · ${r.linked_lecture}` : ''}</span>}
                  <Example on={r.example} />
                  {canMaajem && <Link to="/admin/maajem" className="inline-flex min-h-touch items-center text-link underline underline-offset-4">{t(unanswered ? 'an.link' : 'an.conv')}</Link>}
                  {onNote && <button type="button" onClick={() => onNote(r)} className="min-h-touch text-link underline underline-offset-4">{t('an.addNote')}</button>}
                </div>
              </li>
            ))}
          </ol>
        )}
    </section>
  )
}

/** A-08 notes: human-written only, stored per report period. «إضافة للملاحظات» appends a quoted line to the draft. */
export function Notes({ start, end, append }: { start: string; end: string; append: { id: number; text: string } | null }) {
  const { t, stamp } = useFmt()
  const { can } = useAuth()
  const err = useErrText()
  const q = useQ<{ text: string; updated_at: string | null; author: string | null }>(`/api/admin/analytics/notes?start=${start}&end=${end}`)
  const [text, setText] = useState('')
  const [state, setState] = useState<SaveState>('idle')
  const [at, setAt] = useState<Date>()
  const toast = useToast()
  useEffect(() => { if (q.data) setText(q.data.text) }, [q.data])
  useEffect(() => { if (append) setText((x) => (x ? `${x}\n` : '') + append.text) }, [append])
  const save = async () => {
    setState('saving')
    try { q.setData(await call('PUT', '/api/admin/analytics/notes', { start, end, text })); setState('saved'); setAt(new Date()) } catch (e) { setState('error'); toast({ message: err(e) }) }
  }
  const editable = can('analytics_edit')
  return (
    <section aria-labelledby="an-notes" className="space-y-3 rounded-lg bg-surface p-4 shadow-0">
      <h3 id="an-notes" className="text-h3">{t('an.sec.notes')}</h3>
      <p className="text-caption text-text-secondary">{t('an.notes.help')}</p>
      {editable ? (
        <>
          <TextArea label={t('an.notes.field')} rows={5} maxLength={8000} value={text} onChange={(e) => { setText(e.target.value); setState('idle') }} />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void save()} loading={state === 'saving'}>{t('an.notes.save')}</Button>
            <SaveIndicator state={state} at={at} onRetry={() => void save()} />
            {q.data?.updated_at && state === 'idle' && <span className="text-caption text-text-tertiary">{t('an.notes.by', { d: stamp(q.data.updated_at), name: q.data.author ?? '—' })}</span>}
          </div>
        </>
      ) : <p className="whitespace-pre-wrap text-body">{q.data?.text || t('an.notes.none')}</p>}
    </section>
  )
}

/** A-08 Presidency analytics. */
export default function Analytics() {
  const { f, qs, q, sp, set } = useAnalytics('')
  const { t, n, lang, range, title, topicName, day } = useFmt()
  const { can } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const err = useErrText()
  const narrow = useNarrow()
  const meta = useQ<Meta>('/api/admin/meta')
  const [note, setNote] = useState<{ id: number; text: string } | null>(null)
  const [section, setSection] = useState('lectures')
  const d = q.data
  const loading = !d || q.loading
  const labels: ChartLabels = useMemo(() => ({
    asTable: t('an.cl.asTable'), asChart: t('an.cl.asChart'), csv: t('csv'), loading: t('loading'), empty: t('an.empty'), changePeriod: t('an.changePeriod'), error: t('an.cl.chartErr'), retry: t('retry'),
  }), [t])

  if (q.error?.status === 403) return <Unauthorized />
  const compare = !!d?.range.compare
  const changePeriod = () => document.querySelector<HTMLElement>('[data-an-period]')?.focus()
  const state = (v: unknown[] | object | null | undefined, hasRows = true): 'ready' | 'loading' | 'empty' | 'error' =>
    q.error ? 'error' : !d ? 'loading' : d.errors.length && v === null ? 'error' : hasRows ? 'ready' : 'empty'
  const chart = { labels, lang, onRetry: q.reload, onChangePeriod: changePeriod }
  const top = narrow ? 5 : 10
  const wd = weekdays(lang)
  const sName = (code: string) => t(`an.src.${code}` as AKey)

  const exportCsv = async () => {
    if (!qs) return
    try {
      const r = await fetch(`/api/admin/analytics/export.csv?section=${section}&${qs}`, { credentials: 'same-origin' })
      if (!r.ok) throw new Error(String(r.status))
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: `tibyan-${section}.csv` })
      a.click(); URL.revokeObjectURL(a.href)
    } catch { toast({ message: t('err.network') }) }
  }

  const lecturesTable: ChartTable = { head: [t('an.col.rank'), t('an.col.lecture'), t('an.col.sheikh'), t('an.col.place'), t('an.col.attendance'), ...(compare ? [t('an.col.prior')] : []), t('an.col.source')],
    rows: (d?.top_lectures ?? []).map((r, i) => [i + 1, title(r), r.sheikh ?? '—', r.place ?? '—', r.attendance, ...(compare ? [r.prior ?? 0] : []), r.sources.map(sName).join(' + ')]) }
  const topicsTable: ChartTable = { head: [t('an.col.rank'), t('an.col.topic'), t('an.col.attendance'), ...(compare ? [t('an.col.prior')] : [])], rows: (d?.top_topics ?? []).map((r, i) => [i + 1, topicName(r), r.attendance, ...(compare ? [r.prior ?? 0] : [])]) }
  const langTable: ChartTable = { head: [t('an.col.language'), t('an.captions'), t('an.dubbing'), ...(compare ? [t('an.col.prior')] : [])], rows: (d?.languages ?? []).map((r) => [lang === 'en' ? r.name_en : r.name, r.captions, r.dubbing, ...(compare ? [r.prior ? r.prior.captions + r.prior.dubbing : 0] : [])]) }
  const pts = d?.trend?.points ?? []
  const label = (k: string) => { const p = formatDateParts(day(k), lang, false); return `${p.hijri} · ${p.gregorian}` }
  const trendTable: ChartTable = { head: [t('an.col.date'), t('an.col.attendance'), ...(compare ? [t('an.col.prior')] : []), t('an.answered'), t('an.unanswered')], rows: pts.map((p) => [label(p.date), p.attendance, ...(compare ? [p.prior ?? 0] : []), p.answered, p.unanswered]) }
  const slots = [...Array(6)].map((_, i) => `${localDigits(String(i * 4).padStart(2, '0'), lang)}–${localDigits(String(i * 4 + 4).padStart(2, '0'), lang)}`)
  const heat = d?.heatmap?.values ?? []
  const busiest = heat.flatMap((row, r) => row.map((v, c) => ({ v, r, c }))).sort((a, b) => b.v - a.v)[0]
  const totalQ = pts.reduce((a, p) => a + p.answered + p.unanswered, 0)
  const hasAtt = pts.some((p) => p.attendance > 0)
  const rangeText = d ? range(d.range.start, d.range.end) : null

  const chips = SCOPE_KEYS.filter((k) => f[k]).map((k) => {
    const v = f[k]
    const name = k === 'place' ? t(`an.place.${v}` as AKey) : k === 'topic' ? meta.data?.topics.find((x) => String(x.id) === v)?.name : k === 'sheikh' ? meta.data?.sheikhs.find((x) => String(x.id) === v)?.name : meta.data?.languages.find((x) => x.code === v)?.native_name
    return { k, text: `${t(`an.${k}` as AKey)}: ${name ?? v}` }
  })
  const url = `/admin/analytics/report${sp.toString() ? `?${sp}` : ''}`
  const field = 'min-w-[9rem] flex-1 sm:flex-none'

  return (
    <Page title={t('nav.analytics')} wide actions={<Link to={url} className="t-layer inline-flex min-h-touch items-center gap-2 rounded-sm bg-primary-soft px-4 text-label font-semibold text-link"><FileText size={20} aria-hidden="true" />{t('an.reportLink')}</Link>}>
      <div className="mx-auto max-w-[1280px] space-y-6">
        <SubNav label={t('sub.analytics')} items={[...ANALYTICS_TABS]} />
        {rangeText && <p className="text-body-sm text-text-secondary"><span>{rangeText.hijri}</span> · <span>{rangeText.gregorian}</span></p>}

        <div className="space-y-3">
          <form role="search" aria-label={t('an.filters')} onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3">
            <Select data-an-period label={t('an.period')} className={field} value={f.period} onChange={(e) => set({ period: e.target.value as Period })}>
              {PERIODS.map((p) => <option key={p} value={p}>{t(`an.p.${p}` as AKey)}</option>)}
            </Select>
            {f.period === 'custom' && (
              <>
                <TextField label={t('an.from')} type="date" className={field} value={f.start} onChange={(e) => set({ start: e.target.value })} />
                <TextField label={t('an.to')} type="date" className={field} value={f.end} onChange={(e) => set({ end: e.target.value })} />
              </>
            )}
            <Select label={t('an.place')} className={field} value={f.place} onChange={(e) => set({ place: e.target.value })}>
              <option value="">{t('all')}</option>
              {['makkah', 'madinah', 'remote'].map((p) => <option key={p} value={p}>{t(`an.place.${p}` as AKey)}</option>)}
            </Select>
            <Select label={t('an.topic')} className={field} value={f.topic} onChange={(e) => set({ topic: e.target.value })}>
              <option value="">{t('all')}</option>
              {meta.data?.topics.map((x) => <option key={x.id} value={x.id}>{(lang === 'en' && x.name_en) || x.name}</option>)}
            </Select>
            <Select label={t('an.sheikh')} className={field} value={f.sheikh} onChange={(e) => set({ sheikh: e.target.value })}>
              <option value="">{t('all')}</option>
              {meta.data?.sheikhs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
            <Select label={t('an.lang')} className={field} value={f.lang} onChange={(e) => set({ lang: e.target.value })}>
              <option value="">{t('all')}</option>
              {meta.data?.languages.map((x) => <option key={x.code} value={x.code}>{lang === 'en' ? x.english_name : x.native_name}</option>)}
            </Select>
            <Checkbox label={t('an.compare')} checked={f.compare} onChange={(e) => set({ compare: e.target.checked })} />
          </form>
          <div className="flex flex-wrap items-end gap-3">
            <Select label={t('an.exportSection')} className="min-w-[12rem]" value={section} onChange={(e) => setSection(e.target.value)}>
              {(['kpis', 'lectures', 'topics', 'questions', 'unanswered', 'languages', 'trend'] as const).map((s) => <option key={s} value={s}>{t(({ kpis: 'an.sec.kpis', lectures: 'an.sec.lectures', topics: 'an.sec.topics', questions: 'an.sec.questions', unanswered: 'an.sec.unanswered', languages: 'an.sec.languages', trend: 'an.sec.trend' } as const)[s])}</option>)}
            </Select>
            <Button variant="secondary" onClick={() => void exportCsv()} disabled={!qs}>{t('an.exportCsv')}</Button>
            {chips.length > 0 && (
              <ul aria-label={t('an.activeFilters')} className="flex flex-wrap gap-2">
                {chips.map((c) => <li key={c.k}><RemovableChip removeLabel={t('remove')} onClick={() => set({ [c.k]: '' })}>{c.text}</RemovableChip></li>)}
              </ul>
            )}
          </div>
        </div>

        {!qs ? <EmptyState title={t('an.rangeBad')} /> : (
          <div aria-busy={q.loading} className={q.loading && d ? 'space-y-6 opacity-60 transition-opacity' : 'space-y-6'}>
            {d?.example && <Banner kind="demo" message={t('an.demo')} />}
            {d && d.partial.length > 0 && !d.empty && <p role="status" className="flex items-center gap-2 rounded-sm bg-info-tint p-3 text-body-sm text-info"><Info size={20} aria-hidden="true" className="shrink-0" />{t('an.partial')}</p>}

            <section aria-labelledby="an-kpis">
              <h2 id="an-kpis" className="sr-only">{t('an.sec.kpis')}</h2>
              {d?.kpis ? <Kpis d={d.kpis} /> : d?.errors.includes('kpis') || q.error
                ? <p role="alert" className="rounded-lg bg-surface p-4 text-body-sm text-error shadow-0">{t('an.widgetErr')} <Button variant="ghost" size="sm" onClick={q.reload}>{t('retry')}</Button></p>
                : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <ContentSkeleton key={i} shape="kpi" label={t('loading')} />)}</div>}
            </section>

            {d?.empty ? <EmptyState title={t('an.empty')} action={<Button variant="tonal" onClick={changePeriod}>{t('an.changePeriod')}</Button>} /> : (
              <>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard {...chart} title={t('an.sec.lectures')} csvName="tibyan-top-lectures" table={lecturesTable}
                    state={state(d?.top_lectures, !!d?.top_lectures?.length)}
                    summary={d?.top_lectures?.[0] ? t('an.s.lecture', { title: title(d.top_lectures[0]), n: n(d.top_lectures[0].attendance) }) : t('an.s.none')}>
                    <BarChart lang={lang} priorLabel={t('an.prior')} data={(d?.top_lectures ?? []).slice(0, top).map((r) => ({ label: title(r), values: [r.attendance], prior: compare ? r.prior ?? 0 : undefined, onOpen: can('content_view') ? () => nav(`/admin/lectures/${r.id}`) : undefined }))} />
                  </ChartCard>
                  <ChartCard {...chart} title={t('an.sec.topics')} csvName="tibyan-top-topics" table={topicsTable}
                    state={state(d?.top_topics, !!d?.top_topics?.length)}
                    summary={d?.top_topics?.[0] ? t('an.s.topic', { title: topicName(d.top_topics[0]), n: n(d.top_topics[0].attendance) }) : t('an.s.none')}>
                    <BarChart lang={lang} priorLabel={t('an.prior')} data={(d?.top_topics ?? []).slice(0, narrow ? 5 : 8).map((r) => ({ label: topicName(r), values: [r.attendance], prior: compare ? r.prior ?? 0 : undefined }))} />
                  </ChartCard>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <Ranked title={t('an.sec.questions')} rows={loading && !d ? [] : d?.top_questions ?? null} compare={compare} canMaajem={can('maajem_view')} onNote={can('analytics_edit') ? (r) => setNote({ id: Date.now(), text: `«${r.question}» — ${n(r.count)}` }) : undefined} />
                  <Ranked title={t('an.sec.unanswered')} rows={loading && !d ? [] : d?.unanswered ?? null} unanswered compare={compare} canMaajem={can('maajem_view')} onNote={can('analytics_edit') ? (r) => setNote({ id: Date.now(), text: `«${r.question}» — ${n(r.count)}` }) : undefined} />
                </div>

                <ChartCard {...chart} title={t('an.sec.languages')} csvName="tibyan-language-demand" table={langTable}
                  state={state(d?.languages, !!d?.languages?.length)}
                  summary={d?.languages?.[0] ? t('an.s.lang', { title: lang === 'en' ? d.languages[0].name_en : d.languages[0].name, n: n(d.languages[0].captions + d.languages[0].dubbing) }) : t('an.s.none')}
                  legend={<ChartLegend series={[t('an.captions'), t('an.dubbing')]} />}>
                  <BarChart lang={lang} priorLabel={t('an.prior')} data={(d?.languages ?? []).map((r) => ({ label: lang === 'en' ? r.name_en : r.name, values: [r.captions, r.dubbing], prior: compare ? (r.prior ? r.prior.captions + r.prior.dubbing : 0) : undefined }))} />
                </ChartCard>

                <ChartCard {...chart} title={t('an.sec.trend')} csvName="tibyan-attendance-trend" table={trendTable}
                  state={state(d?.trend, hasAtt)}
                  summary={t('an.s.trend', { n: n(pts.reduce((a, p) => a + p.attendance, 0)), days: n(d?.range.days ?? 0) })}
                  legend={compare ? <ChartLegend line series={[t('an.col.attendance'), t('an.prior')]} /> : undefined}>
                  <LineChart lang={lang} label={t('an.sec.trend')} source={d?.kpis ? sName(d.kpis.attendance.source) : ''} priorLabel={t('an.prior')}
                    points={pts.map((p) => ({ label: label(p.date), axis: formatGregorian(day(p.date), lang), value: p.attendance, prior: compare ? p.prior ?? 0 : undefined }))} />
                </ChartCard>

                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard {...chart} title={t('an.sec.volume')} csvName="tibyan-maajem-volume" state={state(d?.trend, totalQ > 0)}
                    table={{ head: [t('an.col.date'), t('an.answered'), t('an.unanswered')], rows: pts.map((p) => [label(p.date), p.answered, p.unanswered]) }}
                    summary={t('an.s.volume', { n: n(totalQ), u: n(pts.reduce((a, p) => a + p.unanswered, 0)) })}
                    legend={<ChartLegend series={[t('an.answered'), t('an.unanswered')]} />}>
                    <ColumnChart lang={lang} data={pts.map((p) => ({ label: formatGregorian(day(p.date), lang), values: [p.answered, p.unanswered] }))} />
                  </ChartCard>
                  <ChartCard {...chart} title={t('an.sec.heatmap')} csvName="tibyan-time-patterns" state={state(d?.heatmap, heat.some((r) => r.some(Boolean)))}
                    table={{ head: ['', ...slots], rows: heat.map((r, i) => [wd[i], ...r]) }}
                    summary={busiest && busiest.v > 0 ? t('an.s.heat', { when: `${wd[busiest.r]} ${slots[busiest.c]}`, n: n(busiest.v) }) : t('an.s.none')}>
                    <Heatmap label={t('an.sec.heatmap')} lang={lang} rows={wd} cols={slots} values={heat} lowLabel={t('an.low')} highLabel={t('an.high')} />
                  </ChartCard>
                </div>
              </>
            )}

            {d && <Notes start={d.range.start} end={d.range.end} append={note} />}
          </div>
        )}
      </div>
    </Page>
  )
}
