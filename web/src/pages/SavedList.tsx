import { Link } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { IconButton, useToast } from '../components'
import { useLang } from '../i18n'
import { LOCALE } from '../lib/format'
import { formatBytes, removeLecture, useSaved } from '../lib/offline'

/** Lectures saved for offline listening (Settings → التنزيلات and the offline page). `removable` adds the delete button. */
export function SavedList({ removable }: { removable?: boolean }) {
  const { t, lang } = useLang()
  const toast = useToast()
  const items = useSaved()
  if (!items.length) return null
  return (
    <ul className="divide-y divide-border-subtle">
      {items.map((x) => (
        <li key={x.id} className="flex items-center gap-2 py-1">
          <Link to={`/lecture/${x.id}`} className="min-w-0 flex-1 py-2 text-text-primary">
            <span lang="ar" className="block truncate text-body-sm font-medium">{x.title}</span>
            <span className="block truncate text-caption text-text-tertiary">{x.sheikh && `${x.sheikh} · `}<bdi>{formatBytes(x.bytes, LOCALE[lang])}</bdi></span>
          </Link>
          {removable && (
            <IconButton icon={Trash2} label={t('settings.downloadsRemove', { title: x.title })} tooltip={false} onClick={() => void removeLecture(x.id).then(() => toast({ message: t('offline.removedToast') }))} />
          )}
        </li>
      ))}
    </ul>
  )
}
