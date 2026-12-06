import { ArchIllustration, LinkButton } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { useLang } from '../i18n'

/** V-15 Not found. */
export default function NotFound() {
  const { t } = useLang()
  usePageTitle(t('notFound.title'))
  return (
    <div className="mx-auto flex max-w-[420px] flex-col items-center gap-4 px-gutter py-12 text-center">
      <ArchIllustration />
      <h1 className="text-h1">{t('notFound.title')}</h1>
      <p className="text-body text-text-secondary">{t('notFound.body')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <LinkButton to="/">{t('nav.home')}</LinkButton>
        <LinkButton to="/lectures" variant="secondary">{t('nav.lectures')}</LinkButton>
      </div>
    </div>
  )
}
