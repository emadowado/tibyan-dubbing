import { useEffect } from 'react'
import { track } from '../lib/events'
import { useParams } from 'react-router-dom'
import { Button, ContentSkeleton, EmptyState, ErrorState, ExampleBadge, LinkButton } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { ApiError, useApi, type LectureDetail } from '../lib/api'
import { ZubdaSection } from './ZubdaSection'

/** V-04 «الزبدة» deep link: lecture header (96px arch thumbnail, title, sheikh) + the same card as the tab + «شاهد الدرس». */
export default function ZubdaPage() {
  const { id } = useParams()
  const { t, lang } = useLang()
  const { data, error, retry } = useApi<LectureDetail>(`/api/lectures/${id}`)
  const l = data && String(data.id) === id ? data : undefined
  const title = l ? pick(l.title_ar, l.title_translations, lang) : null
  const sheikh = l?.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang) : null
  useEffect(() => { if (l) track(l.id, 'zubda_open') }, [l?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  usePageTitle(title ? `${t('zubda.eyebrow')} · ${title.text}` : t('pages.zubda'))
  return (
    <div className="mx-auto max-w-[720px] space-y-4 px-gutter py-6">
      {error ? (
        error instanceof ApiError && error.status === 404
          ? <EmptyState title={t('lecture.notFound')} body={t('lecture.notFoundBody')} action={<LinkButton to="/lectures" variant="secondary">{t('pages.lectures')}</LinkButton>} />
          : <ErrorState title={t('lecture.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
      ) : !l ? (
        <ContentSkeleton shape="bubble" label={t('common.loading')} />
      ) : (
        <>
          <header className="flex items-center gap-4">
            {l.poster_url
              ? <img src={l.poster_url} alt="" className="arch-mask h-24 w-24 shrink-0 object-cover" />
              : <div aria-hidden="true" className="arch-mask h-24 w-24 shrink-0 bg-surface-tint" />}
            <div className="min-w-0 space-y-1">
              <h1 lang={title!.lang} className="text-h2 font-heading">{title!.text}</h1>
              {sheikh && <p lang={sheikh.lang} className="text-body-sm text-text-secondary">{sheikh.text}</p>}
              {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
            </div>
          </header>
          <ZubdaSection l={l} transcriptHref={`/lecture/${l.id}?tab=transcript`} />
          <LinkButton to={`/lecture/${l.id}`} variant="primary" className="w-full">{t('zubda.watch')}</LinkButton>
        </>
      )}
    </div>
  )
}
