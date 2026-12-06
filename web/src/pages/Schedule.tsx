import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarPlus, ChevronLeft, ChevronRight, MapPin } from 'lucide-react'
import { Button, ContentSkeleton, EmptyState, ErrorState, ExampleBadge, Icon, LinkButton, LiveLabel, NextLabel, SegmentedControl, Select } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { useApi, type LanguagesData, type PlaceRef, type SheikhSummary, type Slot } from '../lib/api'
import { addDays, formatDateParts, formatGregorian, formatHijri, LOCALE, makkahDay, makkahStart } from '../lib/format'
import { cx } from '../lib/cx'
import { useDelayed } from '../lib/useDelayed'
import { useOnline } from '../lib/useOnline'
import { langName } from '../player/langName'
import { LocationSheet } from './LocationSheet'

const KEYS = ['place', 'sheikh', 'lang'] as const
const DAY = /^\d{4}-\d{2}-\d{2}$/

function Session({ slot, now, next, onPlace }: { slot: Slot; now: number; next: boolean; onPlace: (p: PlaceRef) => void }) {
  const { t, lang } = useLang()
  const l = slot.lecture
  const a = new Date(slot.starts_at)
  const b = new Date(slot.ends_at)
  const title = pick(l.title_ar, l.title_translations, lang)
  const sheikh = l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang) : null
  const live = l.live && a.getTime() <= now && now < b.getTime()
  const time = formatDateParts(a, lang).time
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="tabular w-16 shrink-0 rounded-sm bg-surface-sunken py-2 text-center">
        <bdi className="block text-label font-semibold">{time}</bdi>
        <bdi className="block text-caption text-text-tertiary">{formatDateParts(b, lang).time}</bdi>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        {(live || next) && (
          <p>{live ? <LiveLabel label={t('common.live')} /> : <NextLabel label={t('common.next')} when={time} />}</p>
        )}
        <p className="flex items-start gap-2">
          <Link to={`/lecture/${l.id}`} lang={title.lang} className="min-h-touch flex-1 text-body font-semibold text-text-primary">{title.text}</Link>
          {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="mt-1" />}
        </p>
        {sheikh && <p lang={sheikh.lang} className="text-body-sm text-text-secondary">{sheikh.text}</p>}
        {l.place && <p lang="ar" className="text-caption text-text-tertiary">{l.place.name}</p>}
      </div>
      <div className="flex shrink-0">
        {l.place && (
          <button type="button" aria-label={`${t('schedule.location')}: ${l.place.name}`} onClick={() => onPlace(l.place!)} className="t-layer inline-flex size-11 items-center justify-center rounded-pill text-text-secondary">
            <Icon icon={MapPin} size={22} />
          </button>
        )}
        <a href={`/api/schedule/slot/${slot.id}.ics`} download aria-label={`${t('schedule.addCalendar')}: ${title.text}`} className="t-layer inline-flex size-11 items-center justify-center rounded-pill text-text-secondary">
          <Icon icon={CalendarPlus} size={22} />
        </a>
      </div>
    </li>
  )
}

/** V-06 Timetable: Hijri-first week strip, day / week list in Makkah time, filters (place, sheikh, language) in the URL,
 *  per-session and whole-timetable .ics. Same lecture data source as home, the list and the sheikh pages. */
export default function Schedule() {
  const { t, lang } = useLang()
  usePageTitle(t('pages.schedule'))
  const online = useOnline()
  const [sp, setSp] = useSearchParams()
  const [place, setPlace] = useState<PlaceRef | null>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id) }, [])

  const strip = useRef<HTMLOListElement>(null)
  const today = makkahDay(new Date(now))
  const startP = sp.get('start')
  const start = startP && DAY.test(startP) ? startP : today
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const dayP = sp.get('day')
  const day = dayP && days.includes(dayP) ? dayP : days.includes(today) ? today : start
  // keep the selected day visible when the strip scrolls (narrow screens)
  useEffect(() => { strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [day, start])
  const view = sp.get('view') === 'week' ? 'week' : 'day'
  const filters = Object.fromEntries(KEYS.flatMap((k) => (sp.get(k) ? [[k, sp.get(k)!]] : [])))
  const patch = (p: Record<string, string | undefined>) => {
    const out = new URLSearchParams(sp)
    for (const [k, v] of Object.entries(p)) v ? out.set(k, v) : out.delete(k)
    setSp(out, { replace: true })
  }

  const qs = new URLSearchParams(filters).toString()
  const range = `from=${encodeURIComponent(makkahStart(start).toISOString())}&to=${encodeURIComponent(makkahStart(addDays(start, 7)).toISOString())}`
  const { data, error, loading, retry } = useApi<Slot[]>(`/api/schedule?${range}${qs && `&${qs}`}`)
  const skel = useDelayed(loading && !data)
  const sheikhs = useApi<SheikhSummary[]>('/api/sheikhs').data ?? []
  const langs = useApi<LanguagesData>('/api/languages').data
  const published = [...new Set([...(langs?.captions ?? []), ...(langs?.dubbing ?? [])].map((l) => l.code))]

  const byDay = useMemo(() => {
    const m: Record<string, Slot[]> = {}
    for (const s of data ?? []) (m[makkahDay(new Date(s.starts_at))] ??= []).push(s)
    return m
  }, [data])
  const nextId = (data ?? []).find((s) => new Date(s.starts_at).getTime() > now)?.id
  const shown = view === 'week' ? days.filter((d) => byDay[d]) : [day]
  const hasFilter = Object.keys(filters).length > 0
  const calQs = new URLSearchParams({ ...filters, from: makkahStart(today).toISOString() })

  const head = (key: string) => {
    const p = formatDateParts(makkahStart(key, true), lang)
    return <h2 className="text-h3"><bdi>{p.hijri}</bdi> <span className="text-body-sm font-normal text-text-tertiary"><bdi>{p.gregorian}</bdi></span></h2>
  }

  return (
    <div className="mx-auto max-w-content space-y-4 px-gutter py-6">
      <h1 className="text-h1">{t('pages.schedule')}</h1>

      <div className="flex items-center gap-1">
        <button type="button" aria-label={t('schedule.prevWeek')} onClick={() => patch({ start: addDays(start, -7), day: undefined })} className="t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill">
          <Icon icon={ChevronLeft} mirror />
        </button>
        <ol ref={strip} aria-label={t('schedule.strip')} className="flex min-w-0 flex-1 snap-x gap-1 overflow-x-auto">
          {days.map((d) => {
            const date = makkahStart(d, true)
            const on = d === day
            return (
              <li key={d} className="min-w-14 flex-1 snap-center">
                <button
                  type="button"
                  aria-pressed={on}
                  aria-current={d === today ? 'date' : undefined}
                  onClick={() => patch({ day: d })}
                  className={cx('t-layer flex min-h-[72px] w-full flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-md border px-0.5 py-1', on ? 'border-primary bg-primary text-on-primary' : d === today ? 'border-saffron-text' : 'border-border-subtle')}
                >
                  <span className="text-caption">{formatGregorian(date, lang, { weekday: 'short' })}</span>
                  <span className="tabular text-h3 leading-none">{formatHijri(date, LOCALE[lang], { day: 'numeric', timeZone: 'Asia/Riyadh' })}</span>
                  <span className={cx('tabular text-caption', on ? 'opacity-90' : 'text-text-tertiary')}>{formatGregorian(date, lang)}</span>
                  <span aria-hidden="true" className={cx('size-1.5 rounded-pill', byDay[d] ? (on ? 'bg-on-primary' : 'bg-saffron-text') : 'bg-transparent')} />
                  {byDay[d] && <span className="sr-only">{t('schedule.hasLessons')}</span>}
                </button>
              </li>
            )
          })}
        </ol>
        <button type="button" aria-label={t('schedule.nextWeek')} onClick={() => patch({ start: addDays(start, 7), day: undefined })} className="t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill">
          <Icon icon={ChevronRight} mirror />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl label={t('schedule.views')} value={view} onChange={(v) => patch({ view: v === 'week' ? 'week' : undefined })} options={[{ value: 'day', label: t('schedule.viewDay') }, { value: 'week', label: t('schedule.viewWeek') }]} />
        {start !== today && <Button variant="ghost" size="sm" onClick={() => patch({ start: undefined, day: undefined })}>{t('schedule.today')}</Button>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Select label={t('schedule.place')} value={filters.place ?? ''} onChange={(e) => patch({ place: e.target.value || undefined })}>
          <option value="">{t('schedule.all')}</option>
          <option value="makkah">{t('lectures.makkah')}</option>
          <option value="madinah">{t('lectures.madinah')}</option>
        </Select>
        <Select label={t('schedule.sheikh')} value={filters.sheikh ?? ''} onChange={(e) => patch({ sheikh: e.target.value || undefined })}>
          <option value="">{t('schedule.all')}</option>
          {sheikhs.map((s) => <option key={s.id} value={s.id}>{pick(s.name_ar, s.name_translations, lang).text}</option>)}
        </Select>
        <Select label={t('schedule.lang')} value={filters.lang ?? ''} onChange={(e) => patch({ lang: e.target.value || undefined })}>
          <option value="">{t('schedule.all')}</option>
          {published.map((c) => <option key={c} value={c} lang={c}>{langName(c)}</option>)}
        </Select>
      </div>

      <p className="text-caption text-text-tertiary">{t('schedule.zone')}</p>

      {error && !data ? (
        <ErrorState title={online ? t('schedule.error') : t('schedule.offline')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
      ) : !data ? (
        skel && <ContentSkeleton shape="row" count={4} label={t('common.loading')} />
      ) : !shown.length || (view === 'day' && !byDay[day]) ? (
        <>
          {view === 'day' && head(day)}
          <EmptyState
            title={view === 'week' ? t('schedule.emptyWeek') : t('schedule.empty')}
            body={t('schedule.emptyBody')}
            action={hasFilter ? <Button variant="secondary" onClick={() => patch({ place: undefined, sheikh: undefined, lang: undefined })}>{t('schedule.clear')}</Button> : undefined}
          />
        </>
      ) : (
        shown.map((d) => (
          <section key={d} aria-label={formatDateParts(makkahStart(d, true), lang).hijri}>
            {head(d)}
            <ul className="divide-y divide-border-subtle">
              {(byDay[d] ?? []).map((s) => <Session key={s.id} slot={s} now={now} next={s.id === nextId} onPlace={setPlace} />)}
            </ul>
          </section>
        ))
      )}

      <div className="space-y-1 border-t border-border-subtle pt-4">
        <LinkButton href={`/api/schedule.ics?${calQs}`} download variant="secondary" leadingIcon={CalendarPlus}>{t('schedule.addAll')}</LinkButton>
        <p className="text-caption text-text-tertiary">{t('schedule.addAllHelp')}</p>
      </div>
      <LocationSheet place={place} onClose={() => setPlace(null)} />
    </div>
  )
}
