import { useMemo, useState } from 'react'
import { Banner, BarChart, EmptyState, Select } from '../../components'
import { useQ } from '../api'
import { useAT } from '../i18n'
import { Example, Loaded, Page } from '../ui'
import { ANALYTICS_TABS, SubNav } from '../dash'

type Lecture = { source_id: number; title: string; topic: string; starts: number; sessions: number; completed: number; watch_s: number; langs: string[]; example: boolean }
type Health = { lang: string; ok: number; fail: number; status: string }
type Data = {
  demo: boolean
  demo_available: boolean
  empty: boolean
  persistence_note: boolean
  lectures: Lecture[]
  languages: { lang: string; sessions: number; jobs: number }[]
  jobs: { started: number; succeeded: number; failed: number }
  errors: { code: string; count: number }[]
  health: Health[]
  sessions_per_day: { date: string; sessions: number }[]
  session_count: number
  returning_browsers: { value: number | null; reason: string | null; sample?: number }
  questions: { asked: number; unanswered: number; answered: number; most_asked: { text: string; count: number; lang: string; status: string; example?: boolean }[] }
  summary: { kind: string; lang?: string; count?: number; title?: string; watch_s?: number }[]
}

const PERIODS = ['today', '7d', '30d', 'custom'] as const

export default function DubAnalytics() {
  const { t, n } = useAT()
  const [period, setPeriod] = useState<string>('7d')
  const [lang, setLang] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [demo, setDemo] = useState(false)
  const qs = useMemo(() => {
    const p = new URLSearchParams({ period, demo: demo ? '1' : '0' })
    if (lang) p.set('lang', lang)
    if (period === 'custom' && start && end) { p.set('start', start); p.set('end', end) }
    return p.toString()
  }, [period, lang, start, end, demo])
  const q = useQ<Data>(`/api/admin/dubbing?${qs}`)
  const csv = (kind: string) => `/api/admin/dubbing/export.csv?kind=${kind}&${qs}`

  return (
    <Page title={t('dub.title')} actions={q.data?.demo_available ? (
      <button type="button" className="min-h-touch rounded-sm px-3 text-label text-link" onClick={() => setDemo((v) => !v)}>
        {demo ? t('dub.demoOff') : t('dub.demoOn')}
      </button>
    ) : null}>
      <SubNav label={t('sub.analytics')} items={[...ANALYTICS_TABS]} />
      <p className="max-w-prose text-body-sm text-text-secondary">{t('dub.help')}</p>
      <p className="text-caption text-text-tertiary">{t('dub.persist')}</p>
      <p className="text-caption text-text-tertiary">{t('dub.noNationality')}</p>
      {q.data?.demo && <Banner kind="demo" message={t('dub.demo')} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select label={t('dub.period')} value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIODS.map((p) => <option key={p} value={p}>{t(`dub.p.${p}`)}</option>)}
        </Select>
        <Select label={t('dub.lang')} value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="">{t('dub.all')}</option>
          {(q.data?.languages ?? []).map((l) => <option key={l.lang} value={l.lang}>{l.lang}</option>)}
        </Select>
        {period === 'custom' && (
          <>
            <label className="flex flex-col gap-1 text-label">{t('dub.from')}<input type="date" className="min-h-touch rounded-sm border border-border-strong bg-surface px-3" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-label">{t('dub.to')}<input type="date" className="min-h-touch rounded-sm border border-border-strong bg-surface px-3" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </>
        )}
      </div>
      <Loaded q={q}>{(d) => d.empty ? <EmptyState title={t('dub.empty')} body={t('dub.emptyBody')} /> : (
        <div className="space-y-6">
          {!!d.summary.length && (
            <ul className="space-y-1 text-body">
              {d.summary.map((s, i) => (
                <li key={i}>
                  {s.kind === 'top_lang' && t('dub.sum.lang', { lang: s.lang ?? '', n: n(s.count ?? 0) })}
                  {s.kind === 'top_lecture' && t('dub.sum.lecture', { title: s.title ?? '' })}
                  {s.kind === 'questions' && t('dub.sum.questions', { n: n(s.count ?? 0) })}
                </li>
              ))}
            </ul>
          )}
          <section className="space-y-2">
            <h2 className="text-h3">{t('dub.lectures')}</h2>
            <p className="text-caption text-text-tertiary">{t('dub.topicRule')}</p>
            {!d.lectures.length ? <EmptyState title={t('dub.empty')} /> : (
              <ul className="space-y-2">
                {d.lectures.map((row) => (
                  <li key={row.source_id} className="rounded-lg bg-surface p-4 shadow-0">
                    <p className="text-body font-semibold">{row.title} <Example on={row.example} /></p>
                    <p className="text-caption text-text-secondary">{row.topic}</p>
                    <p className="mt-1 text-body-sm text-text-secondary">
                      {t('dub.starts')}: {n(row.starts)} · {t('dub.sessions')}: {n(row.sessions)} · {t('dub.completed')}: {n(row.completed)} · {t('dub.watch')}: {n(Math.round(row.watch_s))}
                    </p>
                    {!!row.langs.length && <p className="text-caption" dir="ltr">{row.langs.join(' · ')}</p>}
                  </li>
                ))}
              </ul>
            )}
            <a className="inline-flex min-h-touch items-center text-link" href={csv('lectures')}>{t('dub.csvLectures')}</a>
          </section>
          <section className="space-y-2">
            <h2 className="text-h3">{t('dub.languages')}</h2>
            {!d.languages.length ? <EmptyState title={t('dub.empty')} /> : (
              <BarChart lang="ar" data={d.languages.map((l) => ({ label: l.lang, values: [l.sessions + l.jobs] }))} />
            )}
          </section>
          <section className="space-y-2">
            <h2 className="text-h3">{t('dub.health')}</h2>
            <p className="text-body-sm text-text-secondary">{t('dub.jobsLine', { s: n(d.jobs.started), ok: n(d.jobs.succeeded), bad: n(d.jobs.failed) })}</p>
            {!d.health.length ? <EmptyState title={t('dub.empty')} /> : (
              <ul className="space-y-2">
                {d.health.map((h) => (
                  <li key={h.lang} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface px-3 py-2">
                    <span dir="ltr" className="font-semibold">{h.lang}</span>
                    <span className="text-body-sm">{({ healthy: t('dub.h.healthy'), degraded: t('dub.h.degraded'), down: t('dub.h.down') } as Record<string, string>)[h.status] || t('dub.h.none')} · {n(h.ok)} / {n(h.fail)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-2">
            <h2 className="text-h3">{t('dub.errors')}</h2>
            {!d.errors.length ? <EmptyState title={t('dub.empty')} /> : (
              <ul className="space-y-1 text-body-sm">{d.errors.map((e) => <li key={e.code} dir="ltr">{e.code}: {n(e.count)}</li>)}</ul>
            )}
            <a className="inline-flex min-h-touch items-center text-link" href={csv('errors')}>{t('dub.csvErrors')}</a>
          </section>
          <section className="space-y-2">
            <h2 className="text-h3">{t('dub.questions')}</h2>
            <p className="text-body-sm">{t('dub.qLine', { a: n(d.questions.asked), u: n(d.questions.unanswered), d: n(d.questions.answered) })}</p>
            {!d.questions.most_asked.length ? <EmptyState title={t('dub.empty')} /> : (
              <ol className="space-y-2">
                {d.questions.most_asked.map((row) => (
                  <li key={row.text} className="rounded-md bg-surface p-3 text-body-sm">
                    <span dir="auto">{row.text}</span> <bdi dir="ltr">({n(row.count)})</bdi>
                  </li>
                ))}
              </ol>
            )}
            <a className="inline-flex min-h-touch items-center text-link" href={csv('questions')}>{t('dub.csvQuestions')}</a>
          </section>
          <section className="space-y-1">
            <h2 className="text-h3">{t('dub.returning')}</h2>
            {d.returning_browsers.value === null ? <p className="text-body-sm text-text-secondary">{t('dub.notMeasured')}</p> : (
              <p className="text-body">{n(Math.round(d.returning_browsers.value * 100))}%</p>
            )}
            <p className="text-caption text-text-tertiary">{t('dub.sessionsToday', { n: n(d.session_count) })}</p>
          </section>
        </div>
      )}</Loaded>
    </Page>
  )
}
