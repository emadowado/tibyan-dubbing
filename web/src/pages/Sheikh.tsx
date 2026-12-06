import { Link, useParams } from 'react-router-dom'
import { Button, ContentSkeleton, EmptyState, ErrorState, ExampleBadge, LectureCard, LinkButton, TopicChip } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { ApiError, useApi, type SheikhDetail } from '../lib/api'
import { formatDateParts, formatNumber } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { useCardData } from './cards'
import { Portrait } from './Sheikhs'

/** V-09 Sheikh page: bio only if provided with its source; lectures (published only), topics, next lessons. */
export default function Sheikh() {
  const { id } = useParams()
  const { t, lang } = useLang()
  const { toCard, labels } = useCardData()
  const { data, error, loading, retry } = useApi<SheikhDetail>(`/api/sheikhs/${id}`)
  const s = data && String(data.id) === id ? data : undefined
  const skel = useDelayed(loading && !s)
  const name = s ? pick(s.name_ar, s.name_translations, lang) : null
  usePageTitle(name?.text ?? t('pages.sheikh'))

  if (error && !s)
    return (
      <div className="mx-auto max-w-content px-gutter py-6">
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title={t('sheikhs.notFound')} action={<LinkButton to="/sheikhs" variant="secondary">{t('pages.sheikhs')}</LinkButton>} />
        ) : (
          <ErrorState title={t('sheikhs.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
        )}
      </div>
    )
  if (!s || !name) return skel ? <ContentSkeleton shape="row" count={4} label={t('common.loading')} className="mx-auto max-w-content px-gutter py-6" /> : null

  return (
    <div className="mx-auto max-w-content space-y-6 px-gutter py-6">
      <header className="flex items-start gap-4">
        <Portrait s={s} className="w-24 shrink-0 sm:w-32" />
        <div className="min-w-0 flex-1 space-y-1">
          <h1 lang={name.lang} className="text-h1 font-heading">{name.text}</h1>
          {s.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
          {s.role_line && <p lang="ar" className="text-body-sm text-text-secondary">{s.role_line}</p>}
          <p className="text-body-sm text-text-secondary">{t('common.lectureCount', { count: s.lecture_count, n: formatNumber(s.lecture_count, lang) })}</p>
        </div>
      </header>
      {s.is_example && <p className="text-body-sm text-text-secondary">{t('sheikhs.exampleNote')}</p>}
      {s.bio && s.bio_source && (
        <section className="space-y-1">
          <p lang="ar" className="text-body">{s.bio}</p>
          <p className="text-caption text-text-tertiary">{t('sheikhs.bioSource', { source: s.bio_source })}</p>
        </section>
      )}

      {s.topics.length > 0 && (
        <section aria-labelledby="sh-topics" className="space-y-2">
          <h2 id="sh-topics" className="text-h3">{t('sheikhs.topics')}</h2>
          <ul className="flex flex-wrap gap-x-2">
            {s.topics.map((tp) => (
              <li key={tp.id}>
                <Link to={`/lectures?sheikh=${s.id}&topic=${tp.slug}`} className="t-hit inline-flex min-h-touch items-center">
                  <span lang={pick(tp.name_ar, tp.name_translations, lang).lang} className="t-visual t-layer inline-flex h-9 items-center rounded-pill bg-surface-sunken px-3.5 text-label text-text-primary">{pick(tp.name_ar, tp.name_translations, lang).text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {s.next_lessons.length > 0 && (
        <section aria-labelledby="sh-next" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 id="sh-next" className="text-h3">{t('sheikhs.next')}</h2>
            <Link to={`/schedule?sheikh=${s.id}`} className="inline-flex min-h-touch items-center text-label">{t('sheikhs.allSchedule')}</Link>
          </div>
          <ul className="divide-y divide-border-subtle">
            {s.next_lessons.map((sl) => {
              const d = formatDateParts(new Date(sl.starts_at), lang)
              const title = pick(sl.lecture.title_ar, sl.lecture.title_translations, lang)
              return (
                <li key={sl.id}>
                  <Link to={`/lecture/${sl.lecture.id}`} className="flex min-h-14 flex-col justify-center py-2 text-text-primary">
                    <span lang={title.lang} className="text-body-sm font-medium">{title.text}</span>
                    <span className="text-caption text-text-secondary"><bdi>{d.hijri}</bdi> · <bdi className="tabular">{d.time}</bdi> {t('common.makkahTime')}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="sh-lectures" className="space-y-2">
        <h2 id="sh-lectures" className="text-h3">{t('sheikhs.lectures', { n: formatNumber(s.lectures.length, lang) })}</h2>
        {s.lectures.length ? (
          <ul>{s.lectures.map((l) => <li key={l.id}><LectureCard data={toCard(l)} variant="list" labels={labels} /></li>)}</ul>
        ) : (
          <p className="text-body-sm text-text-secondary">{t('sheikhs.noLectures')}</p>
        )}
      </section>
    </div>
  )
}
