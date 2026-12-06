import { ArchIllustration, Button, LinkButton } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { useLang } from '../i18n'
import { useSaved } from '../lib/offline'
import { SavedList } from './SavedList'

/** V-14 Offline page (service-worker fallback in M9). Nothing is saved on the device until downloads exist (M4). */
export default function Offline() {
  const { t } = useLang()
  const saved = useSaved()
  usePageTitle(t('offline.title'))
  return (
    <div className="mx-auto flex max-w-[420px] flex-col items-center gap-4 px-gutter py-12 text-center">
      <ArchIllustration />
      <h1 className="text-h1">{t('offline.title')}</h1>
      <p className="text-body text-text-secondary">{t('offline.body')}</p>
      {saved.length ? (
        <section aria-labelledby="saved-h" className="w-full rounded-md bg-surface-sunken p-3 text-start">
          <h2 id="saved-h" className="mb-1 text-h3">{t('offline.savedHeading')}</h2>
          <SavedList />
        </section>
      ) : (
        <p className="w-full rounded-md bg-surface-sunken p-4 text-body-sm text-text-secondary">{t('offline.savedEmpty')}</p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => location.reload()}>{t('common.retry')}</Button>
        <LinkButton to="/" variant="secondary">{t('nav.home')}</LinkButton>
      </div>
    </div>
  )
}
