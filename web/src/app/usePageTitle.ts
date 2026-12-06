import { useEffect } from 'react'
import { useLang } from '../i18n'

/** Unique page titles «الصفحة · تبيان» (prompt §11). */
export function usePageTitle(page?: string) {
  const { t } = useLang()
  useEffect(() => {
    document.title = page ? t('app.pageTitle', { page }) : t('app.name')
  }, [page, t])
}
