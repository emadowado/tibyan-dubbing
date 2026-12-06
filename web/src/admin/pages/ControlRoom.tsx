import { useMemo, useState } from 'react'
import { Maximize2, Minimize2, RefreshCw } from 'lucide-react'
import { BarChart, Button, ChartCard, ColumnChart } from '../../components'
import { cx } from '../../lib/cx'
import { makkahPrayers, type PrayerKey } from '../../lib/prayer'
import { ANALYTICS_TABS, Donut, Gauge, MetricCard, RetiredState, SubNav, isRetired, type Metric, type Retired, useAutoRefresh, useClock, useMetricFmt } from '../dash'
import type { AKey } from '../i18n'
import { Example, Loaded, Page } from '../ui'
import { AsOf, Header, PeriodSelect, Ranked, useChartLabels, usePeriod } from './Performance'

type Named = { name: string; name_en?: string | null }
type Q = { question: string; topic: string | null; topic_en: string | null; count: number; example: boolean }
type CR = {
  totals: { plays: Metric; lectures_done: Metric; homework: Retired; maajem_answered: Metric }
  lectures: { by_topic: (Named & { count: number })[]; hours_by_sheikh: (Named & { hours: number })[]; example: boolean
    top_by_completion: { id: number; title: string; title_en: string | null; plays: number; completion: number | null; example: boolean }[] }
  flow: { by_hour: number[]; peak_hour: number | null; peak: number | null; engagement_by_hour: number[]; example: boolean
    regions: { key: string; share: number | null }[]; country_count: number | null }
  sla: ({ key: string } & (Metric | Retired))[]
  stream: { latency_ms: Metric; checked_at: string | null; caption_sync: Metric; teams_halls: Retired }
  students: Retired
  maajem: { latency: Metric; answered_share: Metric; top_questions: Q[]; languages: { code: string; share: number | null }[] }
  languages: { code: string; name: string; name_en: string; count: number; share: number | null; example: boolean }[]
  as_of: string
}

const SECTIONS = ['lectures', 'flow', 'sla', 'students', 'maajem'] as const
const PRAYERS: PrayerKey[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']

export default function ControlRoom() {
  const { t, n, lang, pct } = useMetricFmt()
  const { f, q, setPeriod } = usePeriod('/api/admin/control-room')
  const labels = useChartLabels()
  const [wall, setWall] = useState(false)
  useAutoRefresh(wall, q.reload)
  const data = q.data as CR | undefined
  const clock = useClock(data?.as_of)
  const nm = (x: Named) => (lang === 'en' && x.name_en) || x.name
  const prayers = useMemo(() => makkahPrayers(new Date()), [])
  const hourLabel = (h: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en', { hour: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, h)))

  return (
    <Page title={t('c.title')} wide>
      <div className={cx('mx-auto max-w-[1440px] space-y-6', wall && 'text-[1.125em]')}>
        <SubNav label={t('sub.analytics')} items={[...ANALYTICS_TABS]} />
        <Header title={t('c.title')}>
          <PeriodSelect value={f.period === 'custom' ? '30d' : f.period} onChange={setPeriod} />
          <Button variant="secondary" size="sm" leadingIcon={RefreshCw} onClick={q.reload} className="print:hidden">{t('d.refresh')}</Button>
          <Button variant="ghost" size="sm" leadingIcon={wall ? Minimize2 : Maximize2} aria-pressed={wall} onClick={() => setWall((w) => !w)} className="print:hidden">
            {wall ? t('d.wallOff') : t('d.wall')}
          </Button>
          {clock && <p className="text-caption text-text-tertiary" aria-live="polite">{t('d.lastUpdate', { t: clock })}</p>}
        </Header>
        <Loaded q={q as never}>{(raw: unknown) => {
          const d = raw as CR
          const fl = d.flow
          return (
            <>
              <AsOf iso={d.as_of} />
              <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard title={t('c.k.plays')} m={d.totals.plays} unit="num" />
                <MetricCard title={t('c.k.lectures_done')} m={d.totals.lectures_done} unit="num" />
                <li><RetiredState title={t('c.k.homework')} compact /></li>
                <MetricCard title={t('c.k.maajem_answered')} m={d.totals.maajem_answered} unit="num" />
              </ul>

              <nav aria-label={t('d.sections')} className="sticky top-0 z-10 -mx-1 overflow-x-auto bg-canvas/95 px-1 py-2 backdrop-blur print:hidden">
                <ul className="flex gap-2">
                  {SECTIONS.map((s) => <li key={s}><a href={`#cr-${s}`} className="t-layer inline-flex min-h-touch items-center whitespace-nowrap rounded-pill border border-border-subtle px-3 text-body-sm">{t(`c.s.${s}` as AKey)}</a></li>)}
                </ul>
              </nav>

              <section id="cr-lectures" aria-labelledby="cr-lectures-h" className="scroll-mt-20 space-y-4">
                <h2 id="cr-lectures-h" className="text-title-sm font-semibold">{t('c.s.lectures')} <Example on={d.lectures.example} /></h2>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard title={t('c.byTopic')} lang={lang} labels={labels} csvName="tibyan-lessons-by-science" state={d.lectures.by_topic.length ? 'ready' : 'empty'}
                    summary={d.lectures.by_topic[0] ? t('c.s.donut', { name: nm(d.lectures.by_topic[0]), n: n(d.lectures.by_topic[0].count) }) : t('an.empty')}
                    table={{ head: [t('p.col.rank'), t('p.col.count')], rows: d.lectures.by_topic.map((r) => [nm(r), r.count]) }}>
                    <Donut label={t('c.byTopic')} rows={d.lectures.by_topic.map((r) => ({ name: nm(r), count: r.count }))} />
                  </ChartCard>
                  <ChartCard title={t('c.hoursBySheikh')} lang={lang} labels={labels} csvName="tibyan-hours-by-sheikh" state={d.lectures.hours_by_sheikh.length ? 'ready' : 'empty'}
                    summary={d.lectures.hours_by_sheikh[0] ? t('c.s.hours', { name: nm(d.lectures.hours_by_sheikh[0]), n: n(d.lectures.hours_by_sheikh[0].hours) }) : t('an.empty')}
                    table={{ head: [t('p.col.rank'), t('p.col.count')], rows: d.lectures.hours_by_sheikh.map((r) => [nm(r), r.hours]) }}>
                    <BarChart lang={lang} data={d.lectures.hours_by_sheikh.map((r) => ({ label: nm(r), values: [r.hours] }))} />
                    <p className="mt-2 text-caption text-text-tertiary">{t('c.hoursDef')}</p>
                  </ChartCard>
                </div>
                <Ranked title={t('c.topCompletion')} col={t('c.q.question')} csv="tibyan-top-completion" empty={t('an.empty')}
                  rows={d.lectures.top_by_completion.map((r) => ({ code: String(r.id), name: r.title, name_en: r.title_en ?? undefined, count: r.plays, share: r.completion, example: r.example }))}
                  nameOf={(r) => (lang === 'en' && r.name_en) || r.name || r.code} />
              </section>

              <section id="cr-flow" aria-labelledby="cr-flow-h" className="scroll-mt-20 space-y-4">
                <h2 id="cr-flow-h" className="text-title-sm font-semibold">{t('c.s.flow')} <Example on={fl.example} /></h2>
                <ChartCard title={t('c.byHour')} lang={lang} labels={labels} csvName="tibyan-plays-by-hour" state={fl.peak ? 'ready' : 'empty'}
                  summary={fl.peak_hour !== null ? t('c.s.hour', { h: hourLabel(fl.peak_hour) }) : t('an.empty')}
                  table={{ head: [t('c.hour'), t('c.k.plays'), t('c.engagement')], rows: fl.by_hour.map((v, h) => [hourLabel(h), v, fl.engagement_by_hour[h]]) }}>
                  {fl.peak_hour !== null && <p className="mb-2 text-body-sm font-semibold">{t('c.peak', { h: hourLabel(fl.peak_hour), n: n(fl.peak ?? 0) })}</p>}
                  <ColumnChart lang={lang} height={180} every={3} data={fl.by_hour.map((v, h) => ({ label: hourLabel(h), values: [v] }))} />
                  <p className="mt-3 text-caption text-text-tertiary">
                    {t('c.prayer')} ({t('approx')}): {PRAYERS.map((p) => `${t(`prayer.${p}` as AKey)} ${hourLabel(Math.floor(prayers[p]))}`).join(' · ')}
                  </p>
                </ChartCard>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard title={t('c.engagement')} lang={lang} labels={labels} csvName="tibyan-engagement-by-hour" state={fl.engagement_by_hour.some(Boolean) ? 'ready' : 'empty'}
                    summary={t('c.engagementDef')} table={{ head: [t('c.hour'), t('c.engagement')], rows: fl.engagement_by_hour.map((v, h) => [hourLabel(h), v]) }}>
                    <ColumnChart lang={lang} height={140} every={6} data={fl.engagement_by_hour.map((v, h) => ({ label: hourLabel(h), values: [v] }))} />
                    <p className="mt-2 text-caption text-text-tertiary">{t('c.engagementDef')}</p>
                  </ChartCard>
                  <ChartCard title={t('c.regions')} lang={lang} labels={labels} csvName="tibyan-regions" state={fl.regions.length ? 'ready' : 'empty'}
                    summary={fl.country_count ? t('c.countries', { n: n(fl.country_count) }) : t('p.countriesEmpty')}
                    table={{ head: [t('c.regions'), t('p.col.share')], rows: fl.regions.map((r) => [t(`c.region.${r.key}` as AKey), r.share ?? '—']) }}>
                    {fl.regions.length ? (
                      <>
                        <BarChart lang={lang} data={fl.regions.map((r) => ({ label: t(`c.region.${r.key}` as AKey), values: [r.share ?? 0] }))} />
                        {fl.country_count && <p className="mt-2 text-body-sm text-text-secondary">{t('c.countries', { n: n(fl.country_count) })}</p>}
                      </>
                    ) : <p className="text-body-sm text-text-secondary">{t('p.countriesEmpty')}</p>}
                  </ChartCard>
                </div>
              </section>

              <section id="cr-sla" aria-labelledby="cr-sla-h" className="scroll-mt-20 space-y-4">
                <h2 id="cr-sla-h" className="text-title-sm font-semibold">{t('c.s.sla')}</h2>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {d.sla.map((s) => isRetired(s) ? <li key={s.key}><RetiredState title={t(`c.sla.${s.key}` as AKey)} compact /></li> : (
                    <li key={s.key} className="flex items-center gap-4 rounded-md border border-border-subtle bg-surface p-4">
                      <Gauge value={(s as Metric).value} label={t(`c.sla.${s.key}` as AKey)} />
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold">{t(`c.sla.${s.key}` as AKey)} <Example on={!!(s as Metric).example} /></p>
                        <p className="text-caption text-text-tertiary">{t(`def.${(s as Metric).def}` as AKey)}</p>
                        {(s as Metric).n != null && <p className="text-caption text-text-tertiary">{t('d.n', { n: n((s as Metric).n ?? 0) })}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="rounded-md border border-border-subtle bg-surface p-4">
                  <h3 className="mb-3 font-semibold">{t('c.stream')}</h3>
                  <dl className="grid gap-4 sm:grid-cols-3">
                    <div><dt className="text-caption text-text-secondary">{t('c.latency')}</dt>
                      <dd className="tabular text-title-sm font-semibold">{d.stream.latency_ms.value != null ? t('c.ms', { v: n(d.stream.latency_ms.value) }) : t('d.noData')}</dd></div>
                    <div><dt className="text-caption text-text-secondary">{t('c.sync')}</dt>
                      <dd className="text-body-sm text-text-secondary">{t(`def.${d.stream.caption_sync.def}` as AKey)}</dd></div>
                    <div><dt className="text-caption text-text-secondary">{t('c.halls')}</dt><dd><span className="text-body-sm text-text-tertiary">{t('d.retiredChip')}</span></dd></div>
                  </dl>
                </div>
              </section>

              <section id="cr-students" aria-labelledby="cr-students-h" className="scroll-mt-20 space-y-4">
                <h2 id="cr-students-h" className="text-title-sm font-semibold">{t('c.s.students')}</h2>
                <RetiredState title={t('c.s.students')} />
              </section>

              <section id="cr-maajem" aria-labelledby="cr-maajem-h" className="scroll-mt-20 space-y-4">
                <h2 id="cr-maajem-h" className="text-title-sm font-semibold">{t('c.s.maajem')}</h2>
                <ul className="grid gap-4 md:grid-cols-2">
                  <MetricCard title={t('c.answeredShare')} m={d.maajem.answered_share} />
                  <MetricCard title={t('c.latency')} m={d.maajem.latency} unit="raw"
                    extra={d.maajem.latency.value != null ? <span className="text-body-sm">{t('c.ms', { v: n(d.maajem.latency.value) })}</span> : undefined} />
                </ul>
                <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
                  <ChartCard title={t('c.topQuestions')} lang={lang} labels={labels} csvName="tibyan-top-questions" state={d.maajem.top_questions.length ? 'ready' : 'empty'}
                    summary={d.maajem.top_questions[0] ? `${d.maajem.top_questions[0].question}: ${n(d.maajem.top_questions[0].count)}` : t('an.empty')}
                    table={{ head: [t('c.q.question'), t('c.q.topic'), t('c.q.count')], rows: d.maajem.top_questions.map((r) => [r.question, (lang === 'en' && r.topic_en) || r.topic || '—', r.count]) }}>
                    <table className="w-full text-body-sm">
                      <thead><tr className="text-start text-caption text-text-secondary">
                        <th scope="col" className="py-2 text-start font-medium">{t('c.q.question')}</th>
                        <th scope="col" className="py-2 text-start font-medium">{t('c.q.topic')}</th>
                        <th scope="col" className="py-2 text-end font-medium">{t('c.q.count')}</th>
                      </tr></thead>
                      <tbody className="m-reveal-row">
                        {d.maajem.top_questions.map((r, i) => (
                          <tr key={i} className="border-t border-border-subtle" style={{ '--m-i': i } as React.CSSProperties}>
                            <td className="py-2 pe-3"><bdi>{r.question}</bdi> <Example on={r.example} /></td>
                            <td className="py-2 pe-3 text-text-secondary">{(lang === 'en' && r.topic_en) || r.topic || '—'}</td>
                            <td className="tabular py-2 text-end font-semibold">{n(r.count)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ChartCard>
                  <ChartCard title={t('c.langMatrix')} lang={lang} labels={labels} csvName="tibyan-question-languages" state={d.maajem.languages.length ? 'ready' : 'empty'}
                    summary={d.maajem.languages[0] ? `${d.maajem.languages[0].code}: ${pct(d.maajem.languages[0].share)}` : t('an.empty')}
                    table={{ head: [t('p.col.lang'), t('p.col.share')], rows: d.maajem.languages.map((r) => [r.code, r.share ?? '—']) }}>
                    <BarChart lang={lang} data={d.maajem.languages.map((r) => ({ label: new Intl.DisplayNames([lang], { type: 'language' }).of(r.code) ?? r.code, values: [r.share ?? 0] }))} />
                  </ChartCard>
                </div>
              </section>
            </>
          )
        }}</Loaded>
      </div>
    </Page>
  )
}
