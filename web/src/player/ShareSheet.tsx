import { useEffect, useState } from 'react'
import { Copy, Share2 } from 'lucide-react'
import { BottomSheet, Button, Switch, useToast } from '../components'
import { pick, useLang } from '../i18n'
import { formatDuration } from '../lib/format'
import { usePlayer } from './PlayerProvider'

/** V-12 Share sheet: link with or without the current time, copy, Web Share; fallback intents. Nothing is simulated. */
export function ShareSheet({ open, onClose, clipId }: { open: boolean; onClose: () => void; clipId?: number }) {
  const { t, lang } = useLang()
  const toast = useToast()
  const { lecture: l, current } = usePlayer()
  const at = Math.floor(current)
  const [withTime, setWithTime] = useState(true)
  useEffect(() => { if (open) setWithTime(at > 0) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null
  const title = pick(l.title_ar, l.title_translations, lang)
  // a clip shares its own page (no time toggle); a lecture can start from the current time
  const timed = !clipId && withTime && at > 0
  const url = clipId ? `${location.origin}/clips/${clipId}` : `${location.origin}/lecture/${l.id}${timed ? `?t=${at}` : ''}`
  const text = title.text
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast({ message: t('share.copied') })
    } catch {
      toast({ message: t('share.copyFailed') })
    }
  }
  const e = encodeURIComponent
  const intents = [
    ['WhatsApp', `https://wa.me/?text=${e(`${text} ${url}`)}`],
    ['Telegram', `https://t.me/share/url?url=${e(url)}&text=${e(text)}`],
    ['X', `https://x.com/intent/post?url=${e(url)}&text=${e(text)}`],
  ]
  return (
    <BottomSheet open={open} onClose={onClose} title={t('share.title')} closeLabel={t('shell.close')}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          {l.poster_url && <img src={l.poster_url} alt="" className="h-14 w-24 shrink-0 rounded-thumb object-cover" />}
          <p lang={title.lang} className="line-clamp-2 text-body-sm font-semibold">{text}</p>
        </div>
        {!clipId && (
          <Switch
            label={<>{t('share.fromTime')} (<bdi dir="ltr" className="tabular">{formatDuration(at)}</bdi>)</>}
            checked={timed}
            disabled={at === 0}
            onChange={(ev) => setWithTime(ev.target.checked)}
            className="w-full"
          />
        )}
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="share-link">{t('share.link')}</label>
          <input id="share-link" readOnly dir="ltr" value={url} onFocus={(ev) => ev.target.select()}
            className="h-12 min-w-0 flex-1 rounded-sm border border-border-strong bg-surface-sunken px-3 text-body-sm text-text-primary" />
          <Button variant="secondary" leadingIcon={Copy} onClick={copy}>{t('share.copy')}</Button>
        </div>
        {'share' in navigator && (
          <Button block leadingIcon={Share2} onClick={() => void navigator.share({ title: text, url }).catch(() => {})}>{t('share.system')}</Button>
        )}
        <ul className="flex flex-wrap gap-2">
          {intents.map(([name, href]) => (
            <li key={name}>
              <a href={href} target="_blank" rel="noopener noreferrer" className="t-layer inline-flex min-h-touch items-center rounded-pill border border-border-strong px-4 text-label text-text-primary">
                <bdi>{name}</bdi>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </BottomSheet>
  )
}
