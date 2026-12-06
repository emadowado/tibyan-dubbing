import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Printer } from 'lucide-react'
import { EmptyState, Logo } from '../../components'
import { formatDateParts } from '../../lib/format'
import { changePct } from '../analyticsLogic'
import { useAT, type AKey } from '../i18n'
import { Loaded } from '../ui'
import { KPI_KEYS, useAnalytics, useFmt, type Data, type Kpi } from './Analytics'
import { ApprovalBar, OpsSection, RecSection } from './ReportExtras'

const INK = 'text-[#1E3B38]'
const CELL = 'border border-[#7A8380] px-2 py-1 align-top'

/** Print table: 1px #7A8380 borders, sunken #E9E4CF header, ≥ 11pt, header repeats on every page. */
function RTable({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="text-[11pt]">{empty}</p>
  return (
    <table className="w-full border-collapse text-[11pt] leading-snug">
      <thead className="[display:table-header-group]">
        <tr>{head.map((h, i) => <th key={i} scope="col" className={`${CELL} bg-[#E9E4CF] text-start font-semibold`}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => <tr key={i} className="[break-inside:avoid]">{r.map((c, j) => <td key={j} className={`${CELL} ${j === 0 ? 'w-8 tabular' : ''}`}>{c}</td>)}</tr>)}
      </tbody>
    </table>
  )
}

const Section = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <section className="space-y-2 pt-5 [break-inside:auto]">
    <h2 className="text-[14pt] font-bold [break-after:avoid]">{n}. {title}</h2>
    {children}
  </section>
)

/** The @page rules need the page numbers and freshness text, so they live in a style element that exists only while the report does. */
function PageStyle({ fresh, lang }: { fresh: string; lang: 'ar' | 'en' }) {
  const css = (s: string) => s.replace(/[\\"\n]/g, ' ')
  const nums = lang === 'ar' ? 'arabic-indic' : 'decimal'
  const word = lang === 'ar' ? ['صفحة', 'من'] : ['Page', 'of']
  return (
    <style>{`
      @page { size: A4 portrait; margin: 18mm; }
      @page { @bottom-center { content: "${word[0]} " counter(page, ${nums}) " ${word[1]} " counter(pages, ${nums}); font: 9pt sans-serif; color: #10271F; }
              @bottom-left { content: "${css(fresh)}"; font: 8pt sans-serif; color: #404342; } }
    `}</style>
  )
}

/** A-09 Presidency report: A4 portrait, 18mm margins, light theme only (print via window.print). */
export default function AnalyticsReport() {
  const { qs, q, sp } = useAnalytics('/report')
  const { t, lang } = useAT()
  useEffect(() => {
    const prev = document.title
    document.title = `${t('an.r.title')} · ${q.data ? `${q.data.range.start} – ${q.data.range.end}` : ''}`
    return () => { document.title = prev }
  }, [t, q.data])
  const back = `/admin/analytics${sp.toString() ? `?${sp}` : ''}`

  return (
    <div className="mx-auto max-w-[210mm] space-y-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to={back} className="t-layer inline-flex min-h-touch items-center gap-2 rounded-sm px-3 text-body-sm text-link"><ArrowRight size={18} aria-hidden="true" className="ltr:rotate-180" />{t('an.r.back')}</Link>
        <button type="button" onClick={() => window.print()} disabled={!q.data} className="t-layer ms-auto inline-flex min-h-touch items-center gap-2 rounded-sm bg-primary px-4 text-label font-semibold text-on-primary disabled:opacity-50">
          <Printer size={20} aria-hidden="true" />{t('an.exportPdf')}
        </button>
        <p className="basis-full text-caption text-text-secondary">{t('an.r.hint')}</p>
      </div>
      {!qs ? <EmptyState title={t('an.rangeBad')} /> : <Loaded q={q}>{(d) => <Sheet d={d} lang={lang} qs={String(qs)} />}</Loaded>}
    </div>
  )
}

function Sheet({ d, lang, qs }: { d: Data; lang: 'ar' | 'en'; qs: string }) {
  const { t, n, range, fresh, stamp, sourceName, title, topicName, qTopic, pct } = useFmt()
  const k = d.kpis
  const compare = d.range.compare
  const r = range(d.range.start, d.range.end)
  const prior = compare && d.range.prior_start && d.range.prior_end ? range(d.range.prior_start, d.range.prior_end) : null
  const gen = formatDateParts(new Date(d.generated_at), lang, false)
  const dash = '—'
  const sName = (c: string) => t(`an.src.${c}` as AKey)
  const maxFresh = k ? [k.lectures, k.attendance, k.questions, k.languages].map((x) => x.fresh).filter(Boolean).sort().pop() : null
  const chg = (x: Kpi) => { const c = changePct(x.value ?? 0, x.prior); return c === null ? dash : pct(c) }
  const ex = (on?: boolean) => (on ? <span className="ms-1 text-[9pt] font-semibold text-[#7A4E00]">({t('example')})</span> : null)
  const ranks = <T,>(rows: T[] | null | undefined, f: (x: T, i: number) => ReactNode[]) => (rows ?? []).map((x, i) => [n(i + 1), ...f(x, i)])
  const used = k ? [...new Set([k.lectures.source, k.attendance.source, ...Object.keys(k.attendance.by_source ?? {}), k.questions.source, k.languages.source])] : []
  const filters = Object.entries(d.filters).filter(([, v]) => v)
  const none = t('an.s.none')

  return (
    <article lang={lang} className={`report-sheet relative bg-[#FFFFFF] ${INK} p-[18mm] shadow-3 max-sm:p-5`} aria-label={t('an.r.title')}>
      <PageStyle fresh={fresh(maxFresh)} lang={lang} />
      {d.example && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden print:fixed">
          <span className="-rotate-[30deg] text-[110pt] font-bold uppercase leading-none opacity-[0.08]">{t('example')}</span>
        </div>
      )}

      <header className="space-y-3 border-b-2 border-[#7A8380] pb-5">
        <div className="flex items-center justify-between gap-4">
          <Logo variant="horizontal" height={40} />
          <p className="text-[10pt]">{t('an.r.generated')}: <span className="tabular">{gen.hijri} · {gen.gregorian}</span></p>
        </div>
        {d.recipient && <p className="text-[12pt]">{d.recipient}</p>}
        <h1 className="text-[24pt] font-bold leading-tight">{t('an.r.title')}</h1>
        <p className="text-[12pt]">{t('an.r.period')}: <span>{r.hijri}</span> · <span>{r.gregorian}</span></p>
        {prior && <p className="text-[11pt]">{t('an.compare')}: {prior.hijri} · {prior.gregorian}</p>}
        {filters.length > 0 && <p className="text-[11pt]">{t('an.r.filtersUsed', { f: filters.map(([key, v]) => `${t(`an.${key}` as AKey)}: ${key === 'place' ? t(`an.place.${v}` as AKey) : v}`).join(lang === 'ar' ? '، ' : ', ') })}</p>}
        {d.example && <p className="inline-block rounded-sm border border-dashed border-[#7A4E00] px-2 py-1 text-[11pt] text-[#7A4E00]">{t('an.demo')}</p>}
        <ApprovalBar qs={qs} />
      </header>

      <Section n={1} title={t('an.sec.kpis')}>
        {k && (
          <RTable empty={none} head={['#', t('an.col.indicator'), t('an.col.value'), ...(compare ? [t('an.col.prior'), t('an.col.change')] : []), t('an.col.source'), t('an.col.fresh')]}
            rows={KPI_KEYS.map((name, i) => [n(i + 1), <>{t(`an.k.${name}` as AKey)}{ex(k[name].example)}</>, <span className="tabular font-semibold">{n(k[name].value ?? 0)}</span>,
              ...(compare ? [<span className="tabular">{k[name].prior === null ? dash : n(k[name].prior!)}</span>, <span className="tabular">{chg(k[name])}</span>] : []),
              sourceName(k[name]), k[name].fresh ? stamp(k[name].fresh!) : dash])} />
        )}
        {k?.answer_rate.value != null && <p className="text-[11pt]">{t('an.k.rate')}: <span className="tabular font-semibold">{n(Math.round(k.answer_rate.value * 100))}{lang === 'ar' ? '٪' : '%'}</span> — {t('an.k.rateHelp')}</p>}
        {d.partial.length > 0 && <p className="text-[11pt]">{t('an.partial')}</p>}
      </Section>

      <Section n={2} title={t('an.sec.lectures')}>
        <RTable empty={none} head={['#', t('an.col.lecture'), t('an.col.sheikh'), t('an.col.place'), t('an.col.date'), t('an.col.attendance'), t('an.col.source')]}
          rows={ranks(d.top_lectures, (x) => [<>{title(x)}{ex(x.example)}</>, (lang === 'en' && x.sheikh_en) || x.sheikh || dash, x.place ?? dash,
            x.date ? formatDateParts(new Date(x.date), lang, false).hijri : dash, <span className="tabular font-semibold">{n(x.attendance)}</span>, x.sources.map(sName).join(' + ')])} />
      </Section>
      <Section n={3} title={t('an.sec.topics')}>
        <RTable empty={none} head={['#', t('an.col.topic'), t('an.col.attendance')]} rows={ranks(d.top_topics, (x) => [topicName(x), <span className="tabular font-semibold">{n(x.attendance)}</span>])} />
      </Section>
      <Section n={4} title={t('an.sec.questions')}>
        <RTable empty={t('an.noQuestions')} head={['#', t('an.col.question'), t('an.col.topic'), t('an.col.count')]}
          rows={ranks(d.top_questions, (x) => [<span lang={x.lang} dir="auto">{x.question}{ex(x.example)}</span>, qTopic(x) ?? dash, <span className="tabular font-semibold">{n(x.count)}</span>])} />
      </Section>
      <Section n={5} title={t('an.sec.unanswered')}>
        <RTable empty={t('an.noQuestions')} head={['#', t('an.col.question'), t('an.col.topic'), t('an.col.count'), t('an.col.status')]}
          rows={ranks(d.unanswered, (x) => [<span lang={x.lang} dir="auto">{x.question}{ex(x.example)}</span>, qTopic(x) ?? dash, <span className="tabular font-semibold">{n(x.count)}</span>, t(`an.st.${x.status ?? 'open'}` as AKey)])} />
      </Section>
      <Section n={6} title={t('an.sec.languages')}>
        <RTable empty={none} head={['#', t('an.col.language'), t('an.captions'), t('an.dubbing')]}
          rows={ranks(d.languages, (x) => [<>{lang === 'en' ? x.name_en : x.name}{ex(x.example)}</>, <span className="tabular">{n(x.captions)}</span>, <span className="tabular">{n(x.dubbing)}</span>])} />
      </Section>
      <Section n={7} title={t('an.sec.notes')}>
        {d.notes?.text ? <p className="whitespace-pre-wrap text-[11pt] leading-relaxed">{d.notes.text}</p> : <p className="text-[11pt]">{t('an.notes.none')}</p>}
      </Section>

      <Section n={8} title={t('rep.ops')}>
        <OpsSection table={(head, rows) => <RTable empty={none} head={head} rows={rows} />} />
      </Section>
      <Section n={9} title={t('rec.title')}>
        <RecSection />
      </Section>

      <footer className="mt-6 space-y-1 border-t border-[#7A8380] pt-3 text-[10pt]">
        <p>{t('an.r.sources', { s: used.map(sName).join(lang === 'ar' ? '، ' : ', ') })}</p>
        <p>{fresh(maxFresh)}</p>
      </footer>
    </article>
  )
}
