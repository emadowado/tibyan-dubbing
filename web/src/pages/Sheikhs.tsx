import { Link } from 'react-router-dom'
import { ArchMask, Button, ContentSkeleton, EmptyState, ErrorState, ExampleBadge, LogoSymbol } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { useApi, type SheikhSummary } from '../lib/api'
import { formatNumber } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'

/** Arch-top portrait; no photo → the brand mark (never a stock face). */
export function Portrait({ s, className = '' }: { s: Pick<SheikhSummary, 'photo_url'>; className?: string }) {
  return (
    <ArchMask className={`flex aspect-[3/4] items-center justify-center bg-surface-tint ${className}`}>
      {s.photo_url ? <img src={s.photo_url} alt="" className="size-full object-cover" /> : <span className="opacity-60"><LogoSymbol height={44} /></span>}
    </ArchMask>
  )
}

/** V-08 Sheikhs directory. Counts come from the data (published lectures only); the role line only if it exists. */
export default function Sheikhs() {
  const { t, lang } = useLang()
  usePageTitle(t('pages.sheikhs'))
  const { data, error, loading, retry } = useApi<SheikhSummary[]>('/api/sheikhs')
  const skel = useDelayed(loading && !data)
  return (
    <div className="mx-auto max-w-content space-y-4 px-gutter py-6">
      <div>
        <h1 className="text-h1">{t('pages.sheikhs')}</h1>
        {data && <p role="status" className="text-caption text-text-secondary">{t('sheikhs.count', { count: data.length, n: formatNumber(data.length, lang) })}</p>}
      </div>
      {error && !data ? (
        <ErrorState title={t('sheikhs.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
      ) : !data ? (
        skel && <ContentSkeleton shape="card" count={4} label={t('common.loading')} className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 3xl:grid-cols-5" />
      ) : !data.length ? (
        <EmptyState title={t('sheikhs.empty')} />
      ) : (
        <>
          {data.some((s) => s.is_example) && <p className="text-body-sm text-text-secondary">{t('sheikhs.exampleNote')}</p>}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 xl:grid-cols-4 3xl:grid-cols-5">
            {data.map((s) => {
              const name = pick(s.name_ar, s.name_translations, lang)
              return (
                <li key={s.id}>
                  <Link to={`/sheikhs/${s.id}`} className="block text-text-primary">
                    <Portrait s={s} />
                    <p lang={name.lang} className="mt-2 text-label font-semibold">{name.text}</p>
                  </Link>
                  {s.role_line && <p lang="ar" className="text-caption text-text-secondary">{s.role_line}</p>}
                  <p className="flex flex-wrap items-center gap-1 text-caption text-text-tertiary">
                    {s.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
                    {t('common.lectureCount', { count: s.lecture_count, n: formatNumber(s.lecture_count, lang) })}
                  </p>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
