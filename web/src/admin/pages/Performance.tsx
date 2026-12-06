import { useMemo, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Info, Printer } from 'lucide-react'
import { Button, ChartCard, ColumnChart, EmptyState, Select, type ChartLabels } from '../../components'
import { apiQuery, PERIODS, readFilters, type Period } from '../analyticsLogic'
import { useQ } from '../api'
import { ANALYTICS_TABS, MetricCard, Panel, SubNav, type Metric, type PanelData, type Retired, useMetricFmt } from '../dash'
import { useAT, type AKey } from '../i18n'
import { Example, Loaded, Page } from '../ui'

type Row = { code: string; name?: string; name_en?: string; count: number; share?: number | null; example: boolean }
export type PerfData = {
  range: { start: string; end: string; days: number }
  return_rate_7d: { value: number | null; days: number[]; def: string; example: boolean; needs?: string }
  active_visitors: Metric
  quiz_avg: Metric
  languages: Row[]
  countries: Row[]
  panels: { lectures: PanelData; students: Retired; maajem: PanelData; visitors: PanelData }
  as_of: string
}

/** Period filter shared with A-08 (same URL parameter, so moving between the analytics pages keeps the period). */
export function usePeriod(path: string) {
  const [sp, setSp] = useSearchParams()
  const f = readFilters(sp)
  const qs = apiQuery({ ...f, place: '', topic: '', sheikh: '', lang: '' })
  const q = useQ<unknown>(qs ? `${path}?${qs}` : null)
  const setPeriod = (p: Period) => { const n = new URLSearchParams(sp); if (p === '30d') n.delete('period'); else n.set('period', p); setSp(n, { replace: true }) }
  return { f, q, setPeriod }
}

export function PeriodSelect({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const { t } = useAT()
  return (
    <Select label={t('an.period')} className="min-w-[10rem]" value={value} onChange={(e) => onChange(e.target.value as Period)}>
      {PERIODS.filter((p) => p !== 'custom').map((p) => <option key={p} value={p}>{t(`an.p.${p}` as AKey)}</option>)}
    </Select>
  )
}

export function useChartLabels(): ChartLabels {
  const { t } = useAT()
  return useMemo(() => ({ asTable: t('an.cl.asTable'), asChart: t('an.cl.asChart'), csv: t('csv'), loading: t('loading'), empty: t('an.empty'), changePeriod: t('an.changePeriod'), error: t('an.cl.chartErr'), retry: t('retry') }), [t])
}

export function AsOf({ iso }: { iso: string }) {
  const { t, lang } = useAT()
  const d = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(iso))
  return <p className="text-caption text-text-tertiary">{t('d.asOf', { d })}</p>
}

/** Ranked table with inline bar (rank chips ١…١٠, numbers end-aligned, bar grows from inline-start). */
export function Ranked({ title, rows, nameOf, empty, csv, col }: { title: string; rows: Row[]; nameOf: (r: Row) => string; empty: string; csv: string; col: string }) {
  const { t, n, pct } = useMetricFmt()
  const labels = useChartLabels()
  const { lang } = useAT()
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <ChartCard title={title} lang={lang} labels={labels} csvName={csv} state={rows.length ? 'ready' : 'empty'}
      summary={rows[0] ? `${nameOf(rows[0])}: ${n(rows[0].count)}` : empty}
      table={{ head: [t('p.col.rank'), col, t('p.col.count'), t('p.col.share')], rows: rows.map((r, i) => [i + 1, nameOf(r), r.count, r.share ?? '—']) }}>
      {!rows.length ? <p className="text-body-sm text-text-secondary">{empty}</p> : (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.code} className="grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-2 text-body-sm" style={{ '--m-i': i } as React.CSSProperties}>
              <span className="tabular inline-flex size-7 items-center justify-center rounded-pill bg-surface-sunken text-caption font-semibold">{n(i + 1)}</span>
              <span className="truncate">{nameOf(r)} <Example on={r.example} /></span>
              <span className="h-2 rounded-pill bg-surface-sunken" aria-hidden="true"><span className="m-reveal-bar block h-full rounded-pill bg-viz-2 t-pat-1" style={{ width: `${(r.count / max) * 100}%` }} /></span>
              <span className="tabular text-end font-semibold">{r.share != null ? pct(r.share) : n(r.count)}</span>
            </li>
          ))}
        </ol>
      )}
    </ChartCard>
  )
}

const REGION_NAMES = (lang: 'ar' | 'en') => new Intl.DisplayNames([lang === 'ar' ? 'ar' : 'en'], { type: 'region' })

export function Header({ title, children }: { title: string; children?: ReactNode }) {
  const { t } = useAT()
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-3">{children}</div>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Link to="/admin/account#about" className="t-layer inline-flex min-h-touch items-center gap-1.5 rounded-sm px-3 text-body-sm text-link"><Info size={18} aria-hidden="true" />{t('d.whatMoved')}</Link>
        <Button variant="ghost" size="sm" leadingIcon={Printer} onClick={() => window.print()} aria-label={`${t('d.print')}: ${title}`}>{t('d.print')}</Button>
      </div>
    </div>
  )
}

export default function Performance() {
  const { t, n, lang, pct } = useMetricFmt()
  const { f, q, setPeriod } = usePeriod('/api/admin/performance')
  const labels = useChartLabels()
  const regions = useMemo(() => REGION_NAMES(lang), [lang])
  return (
    <Page title={t('p.title')} wide>
      <div className="mx-auto max-w-[1440px] space-y-6">
        <SubNav label={t('sub.analytics')} items={[...ANALYTICS_TABS]} />
        <Header title={t('p.title')}><PeriodSelect value={f.period === 'custom' ? '30d' : f.period} onChange={setPeriod} /></Header>
        <Loaded q={q as never}>{(raw: unknown) => {
          const d = raw as PerfData
          const r7 = d.return_rate_7d
          return (
            <>
              <AsOf iso={d.as_of} />
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <MetricCard code="Q1" title={t('p.q1')} m={{ value: r7.value, def: r7.def, example: r7.example }} note={r7.needs ? t(`d.needs.${r7.needs}` as AKey) : undefined} />
                <MetricCard code="Q17" title={t('p.q17')} m={d.active_visitors} unit="num" />
                <MetricCard code="Q7" title={t('p.q7')} m={d.quiz_avg} />
              </ul>
              <ChartCard title={t('p.returnChart')} lang={lang} labels={labels} csvName="tibyan-return-7d" state={r7.days.length ? 'ready' : 'empty'}
                summary={r7.days.length ? `${t('p.day', { n: n(7) })}: ${pct(r7.days[6])}` : t(`d.needs.${r7.needs ?? 'C-1'}` as AKey)}
                table={{ head: [t('p.col.rank'), t('p.col.share')], rows: r7.days.map((v, i) => [t('p.day', { n: n(i + 1) }), v]) }}>
                <ColumnChart lang={lang} height={180} every={1} data={r7.days.map((v, i) => ({ label: t('p.day', { n: n(i + 1) }), values: [v] }))} />
              </ChartCard>
              <div className="grid gap-4 lg:grid-cols-2">
                <Ranked title={t('p.languages')} col={t('p.col.lang')} csv="tibyan-languages" rows={d.languages} empty={t('an.empty')} nameOf={(r) => (lang === 'en' ? r.name_en : r.name) ?? r.code} />
                <Ranked title={t('p.countries')} col={t('p.col.country')} csv="tibyan-countries" rows={d.countries} empty={t('p.countriesEmpty')} nameOf={(r) => regions.of(r.code) ?? r.code} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Panel code="MQ-01" title={t('p.panel.lectures')} tag={t('p.tag.lectures')} headlineLabel={t('p.h.lectures')} d={d.panels.lectures}
                  footer={t('p.f.broadcast_hours', { v: d.panels.lectures.footer.value === null ? t('d.noData') : t('p.hours', { v: n(d.panels.lectures.footer.value) }) })} />
                <Panel code="MQ-02" title={t('p.panel.students')} tag={t('p.tag.students')} headlineLabel="" d={d.panels.students} />
                <Panel code="MQ-03" title={t('p.panel.maajem')} tag={t('p.tag.maajem')} headlineLabel={t('p.h.maajem')} d={d.panels.maajem}
                  footer={t('p.f.questions', { v: d.panels.maajem.footer.value === null ? t('d.noData') : n(d.panels.maajem.footer.value) })} />
                <Panel code="MQ-04" title={t('p.panel.visitors')} tag={t('p.tag.visitors')} headlineLabel={t('p.h.visitors')} d={d.panels.visitors}
                  footer={t('p.f.active_visitors', { v: n(d.panels.visitors.footer.value ?? 0) })} />
              </div>
              {!d.languages.length && !d.active_visitors.value && <EmptyState title={t('an.empty')} />}
            </>
          )
        }}</Loaded>
      </div>
    </Page>
  )
}
