import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarPlus, ChevronRight, Play } from 'lucide-react'
import {
  ArchMask, ContentSkeleton, DateTime, EmptyState, ErrorState, ExampleBadge, Icon, LectureCard, LinkButton, LiveLabel,
  Logo, LogoSymbol, MaajimMark, NextLabel, Skeleton, Button,
} from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { useApi, type HomeData, type Slot } from '../lib/api'
import { formatDuration, formatNumber, LOCALE } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { useCardData } from './cards'

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-h2">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Hero (V-01 item 2): live → next lesson → brand hero. Never invents a live state. */
function Hero({ data }: { data?: HomeData }) {
  const { t, lang } = useLang()
  const hero = data?.hero
  if (!hero || hero.kind === 'none' || !hero.lecture) {
    return (
      <section className="brand-pattern flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-xl bg-surface-tint px-6 py-10 text-center">
        <Logo variant="stacked" height={72} />
        <p className="text-body-lg text-text-secondary">{t('app.tagline')}</p>
        <LinkButton to="/lectures" variant="saffron" size="lg">{t('home.browse')}</LinkButton>
      </section>
    )
  }
  const l = hero.lecture
  const title = pick(l.title_ar, l.title_translations, lang)
  const when = hero.slot ? new Date(hero.slot.starts_at) : null
  return (
    <section aria-labelledby="hero-title" className="overflow-hidden rounded-xl bg-surface shadow-1">
      <ArchMask className="relative flex aspect-[16/9] xl:aspect-[21/9] items-center justify-center bg-surface-tint">
        {l.poster_url ? <img src={l.poster_url} alt="" className="size-full object-cover" /> : <span className="opacity-60"><LogoSymbol height={72} /></span>}
        {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="absolute top-[22%] start-4" />}
      </ArchMask>
      <div className="space-y-3 p-4 xl:p-6">
        {hero.kind === 'live' ? <LiveLabel label={t('common.live')} /> : <NextLabel label={t('common.next')} when={when ? new Intl.DateTimeFormat(LOCALE[lang], { weekday: 'long', timeZone: 'Asia/Riyadh' }).format(when) : ''} />}
        <h2 id="hero-title" lang={title.lang} className="text-h1 font-heading">{title.text}</h2>
        <p className="text-body text-text-secondary">
          {l.sheikh && pick(l.sheikh.name_ar, l.sheikh.name_translations, lang).text}
          {l.place && <> · {l.place.name}</>}
        </p>
        {when && <DateTime date={when} lang={lang} time zoneLabel={t('common.makkahTime')} className="text-body-sm" />}
        <div className="flex flex-wrap gap-2 pt-1">
          {hero.kind === 'live' ? (
            <LinkButton to={`/lecture/${l.id}`} variant="saffron" leadingIcon={Play}>{t('home.watchNow')}</LinkButton>
          ) : (
            <>
              <LinkButton href={`/api/schedule/${l.id}.ics`} download variant="tonal" leadingIcon={CalendarPlus}>{t('home.addToCalendar')}</LinkButton>
              <LinkButton to={`/lecture/${l.id}`} variant="secondary">{t('home.lessonDetails')}</LinkButton>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

/** Desktop side stack: the next lessons after the hero (V-01 desktop 4/12). */
function Upcoming({ slots }: { slots: Slot[] }) {
  const { t, lang } = useLang()
  if (!slots.length) return null
  return (
    <section aria-labelledby="upcoming" className="space-y-2">
      <h2 id="upcoming" className="text-h3">{t('home.upcoming')}</h2>
      <ul className="divide-y divide-border-subtle rounded-lg bg-surface shadow-0">
        {slots.map((s) => {
          const title = pick(s.lecture.title_ar, s.lecture.title_translations, lang)
          return (
            <li key={s.id}>
              <Link to={`/lecture/${s.lecture.id}`} className="t-layer flex min-h-touch items-center gap-3 p-3 text-text-primary">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex items-start gap-2">
                    <span lang={title.lang} className="line-clamp-2 text-body-sm font-semibold">{title.text}</span>
                    {s.lecture.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
                  </p>
                  <DateTime date={new Date(s.starts_at)} lang={lang} time weekday={false} zoneLabel={t('common.makkahTime')} className="text-caption" />
                </div>
                <Icon icon={ChevronRight} size={20} mirror className="text-text-tertiary" />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function Home() {
  const { t, lang } = useLang()
  usePageTitle(t('home.title'))
  const { data, error, loading, retry } = useApi<HomeData>('/api/home')
  const showSkeleton = useDelayed(loading && !data)
  const { toCard, labels } = useCardData()

  return (
    <div className="mx-auto max-w-content space-y-8 px-gutter py-4 xl:py-8">
      <h1 className="sr-only">{t('app.name')}</h1>

      {/* Hero + next lessons (desktop 8/4) */}
      {loading && !data ? (
        showSkeleton ? <Skeleton className="arch-mask h-[360px] w-full rounded-none" /> : <div className="h-[360px]" />
      ) : (
        <div className="grid gap-6 xl:grid-cols-12">
          <div className="xl:col-span-8"><Hero data={data} /></div>
          <div className="xl:col-span-4"><Upcoming slots={data?.upcoming ?? []} /></div>
        </div>
      )}

      <Section title={t('home.latest')} action={data?.latest.length ? <Link to="/lectures" className="inline-flex min-h-touch items-center text-label">{t('common.viewAll')}</Link> : undefined}>
        {error ? (
          <ErrorState title={t('home.error')} body={t('home.errorBody')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
        ) : loading && !data ? (
          showSkeleton && <ContentSkeleton shape="card" count={3} label={t('common.loading')} className="grid grid-cols-1 gap-4 md:grid-cols-3" />
        ) : data?.latest.length ? (
          <ul className="-mx-gutter flex snap-x gap-4 overflow-x-auto px-gutter pb-2 xl:mx-0 xl:grid xl:grid-cols-4 xl:overflow-visible xl:px-0">
            {data.latest.map((l) => (
              <li key={l.id} className="contents xl:block">
                <LectureCard data={toCard(l)} variant="row" className="xl:w-full" labels={labels} ctaLabel={t('common.watch')} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={t('home.empty')} body={t('home.emptyBody')} />
        )}
      </Section>

      {!!data?.topics.length && (
        <Section title={t('home.topics')}>
          <ul className="-mx-gutter flex gap-2 overflow-x-auto px-gutter lg:flex-wrap">
            {data.topics.map((tp) => {
              const name = pick(tp.name_ar, tp.name_translations, lang)
              return (
                <li key={tp.id} className="shrink-0">
                  <Link to={`/lectures?topic=${tp.slug}`} className="t-hit inline-flex min-h-touch items-center">
                    <span lang={name.lang} className="t-visual t-layer inline-flex h-9 items-center rounded-pill bg-surface-sunken px-3.5 text-label text-text-primary">{name.text}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {/* معاجم teaser: shown even when there are no lectures */}
        <section className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6 shadow-1">
          <MaajimMark size={40} />
          <h2 className="text-h3">{t('home.maajemTitle')}</h2>
          <p className="text-body-sm text-text-secondary">{t('home.maajemBody')}</p>
          <LinkButton to="/maajem" variant="primary">{t('home.maajemCta')}</LinkButton>
        </section>
        <section className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6 shadow-1">
          <h2 className="text-h3">{t('home.dubTitle')}</h2>
          <p className="text-body-sm text-text-secondary">{t('home.dubBody')}</p>
          <LinkButton to="/watch" variant="saffron">{t('home.dubCta')}</LinkButton>
        </section>

        {!!data?.clips.length && (
          <Section title={t('home.clips')}>
            <ul className="-mx-gutter flex snap-x gap-3 overflow-x-auto px-gutter pb-2 xl:mx-0 xl:px-0">
              {data.clips.map((c) => (
                <li key={c.id} className="shrink-0 snap-start">
                  <Link to={`/clips/${c.id}`} className="group block w-[140px] text-text-primary">
                    <div className="relative flex h-[248px] items-center justify-center overflow-hidden rounded-lg bg-surface-tint">
                      <span className="opacity-60"><LogoSymbol height={40} /></span>
                      {c.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="absolute top-2 start-2" />}
                      <bdi dir="ltr" className="tabular absolute bottom-2 end-2 rounded-xs bg-[rgb(0_0_0/0.72)] px-1.5 text-caption text-caption-text">
                        {formatDuration((c.end_ms - c.start_ms) / 1000)}
                      </bdi>
                    </div>
                    <p lang="ar" className="mt-2 line-clamp-2 text-label">{c.title}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>

      {!!data?.sheikhs.length && (
        <Section title={t('home.sheikhs')} action={<Link to="/sheikhs" className="inline-flex min-h-touch items-center text-label">{t('common.viewAll')}</Link>}>
          <ul className="-mx-gutter flex snap-x gap-4 overflow-x-auto px-gutter pb-2">
            {data.sheikhs.map((s) => {
              const name = pick(s.name_ar, s.name_translations, lang)
              return (
                <li key={s.id} className="w-[120px] shrink-0 snap-start">
                  <Link to={`/sheikhs/${s.id}`} className="block text-text-primary">
                    <ArchMask className="flex aspect-[3/4] items-center justify-center bg-surface-tint">
                      {s.photo_url ? <img src={s.photo_url} alt="" className="size-full object-cover" /> : <span className="opacity-60"><LogoSymbol height={36} /></span>}
                    </ArchMask>
                    <p lang={name.lang} className="mt-2 text-label">{name.text}</p>
                  </Link>
                  <p className="flex flex-wrap items-center gap-1 text-caption text-text-tertiary">
                    {s.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
                    {t('common.lectureCount', { count: s.lecture_count, n: formatNumber(s.lecture_count, lang) })}
                  </p>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
    </div>
  )
}
