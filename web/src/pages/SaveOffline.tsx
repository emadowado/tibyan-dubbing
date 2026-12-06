import { useEffect, useRef, useState } from 'react'
import { Check, Download, Trash2 } from 'lucide-react'
import { Button, Icon, useToast } from '../components'
import { pick, useLang } from '../i18n'
import type { LectureDetail } from '../lib/api'
import { LOCALE } from '../lib/format'
import { audioOf, formatBytes, offlineSupported, removeLecture, saveLecture, useSaved } from '../lib/offline'

/** «حفظ للاستماع دون اتصال» (§6.2): saves the lecture's audio + transcript/captions into Cache Storage, with progress
 *  and removal. Only for lectures that have an audio file; hidden where the browser has no Cache Storage. */
export function SaveOffline({ l }: { l: LectureDetail }) {
  const { t, lang } = useLang()
  const toast = useToast()
  const item = useSaved().find((x) => x.id === l.id)
  const [busy, setBusy] = useState<number | null | false>(false) // false idle · null saving, size unknown · 0–1 progress
  const ac = useRef<AbortController>()
  useEffect(() => () => ac.current?.abort(), [])
  const media = audioOf(l)
  if (!media || !offlineSupported()) return null

  const save = async () => {
    ac.current = new AbortController()
    setBusy(null)
    try {
      await saveLecture(l, { title: pick(l.title_ar, l.title_translations, lang).text, sheikh: l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang).text : '' }, setBusy, ac.current.signal)
      toast({ message: t('offline.savedToast') })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast({ message: t('offline.failed') })
    }
    setBusy(false)
  }

  if (item)
    return (
      <>
        <span className="inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-pill bg-surface-saffron-tint px-4 text-label text-saffron-text">
          <Icon icon={Check} size={20} />{t('offline.saved')}
        </span>
        <Button variant="ghost" leadingIcon={Trash2} onClick={() => void removeLecture(l.id).then(() => toast({ message: t('offline.removedToast') }))}>{t('offline.remove')}</Button>
      </>
    )
  if (busy !== false)
    return (
      <Button variant="tonal" disabled leadingIcon={Download} aria-live="polite">
        {busy === null ? t('offline.savingPlain') : t('offline.saving', { p: new Intl.NumberFormat(LOCALE[lang], { style: 'percent' }).format(busy) })}
      </Button>
    )
  return (
    <Button variant="tonal" leadingIcon={Download} onClick={() => void save()}>
      {t('offline.save')}{media.size_bytes ? <> (<bdi>{formatBytes(media.size_bytes, LOCALE[lang])}</bdi>)</> : null}
    </Button>
  )
}
