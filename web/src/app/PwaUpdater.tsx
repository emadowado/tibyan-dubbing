import { useEffect } from 'react'
import { Workbox } from 'workbox-window'
import { useToast } from '../components/Toast'
import { useLang } from '../i18n'

/** Registers /sw.js (production only) and offers «تحديث» when a new worker is waiting. */
export function PwaUpdater() {
  const toast = useToast()
  const { t } = useLang()
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const wb = new Workbox('/sw.js')
    wb.addEventListener('waiting', () => {
      toast({ message: t('banner.updateReady'), actionLabel: t('banner.updateAction'), onAction: () => {
        wb.addEventListener('controlling', () => location.reload())
        wb.messageSkipWaiting()
      } })
    })
    wb.register().catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
