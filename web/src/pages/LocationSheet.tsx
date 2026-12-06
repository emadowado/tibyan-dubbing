import { Copy, Share2 } from 'lucide-react'
import { ArchIllustration, BottomSheet, Button, ExampleBadge, useToast } from '../components'
import { useLang } from '../i18n'
import type { PlaceRef } from '../lib/api'

/** V-07 Location sheet. Only what the data has: name, floor, nearest gate, text directions. The data carries no
 *  coordinates and no plan image, so there is no map link and no plan: the arch illustration says «مثال توضيحي». */
export function LocationSheet({ place, onClose }: { place: PlaceRef | null; onClose: () => void }) {
  const { t } = useLang()
  const toast = useToast()
  const mosque = place ? (place.mosque === 'remote' ? t('location.remote') : t(`lectures.${place.mosque}`)) : ''
  const lines = place?.directions_text?.split('\n').map((x) => x.trim()).filter(Boolean) ?? []
  const text = place ? [place.name, mosque, place.floor && `${t('location.floor')}: ${place.floor}`, place.nearest_gate && `${t('location.gate')}: ${place.nearest_gate}`, ...lines].filter(Boolean).join('\n') : ''
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast({ message: t('location.copied') })
    } catch {
      toast({ message: t('share.copyFailed') })
    }
  }
  const facts = place ? [[t('location.floor'), place.floor], [t('location.gate'), place.nearest_gate]].filter((x): x is [string, string] => !!x[1]) : []
  return (
    <BottomSheet open={!!place} onClose={onClose} title={t('location.title')} closeLabel={t('shell.close')}>
      {place && (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-1 rounded-md bg-surface-tint py-4 text-center">
            <ArchIllustration size={64} />
            <p className="text-caption text-text-secondary">{t('location.illustrative')}</p>
          </div>
          <div>
            <p className="flex items-center gap-2">
              <span lang="ar" className="text-h3">{place.name}</span>
              {place.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
            </p>
            <p className="text-body-sm text-text-secondary">{mosque}</p>
          </div>
          {facts.length > 0 && (
            <dl className="grid grid-cols-2 gap-3">
              {facts.map(([k, v]) => (
                <div key={k} className="rounded-sm bg-surface-sunken p-3">
                  <dt className="text-caption text-text-tertiary">{k}</dt>
                  <dd lang="ar" className="text-body-sm font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {lines.length > 0 ? (
            <ul lang="ar" className="list-disc space-y-1 ps-5 text-body-sm">{lines.map((x, i) => <li key={i}>{x}</li>)}</ul>
          ) : (
            !facts.length && <p className="text-body-sm text-text-secondary">{t('location.none')}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" leadingIcon={Copy} onClick={copy}>{t('location.copy')}</Button>
            {'share' in navigator && <Button variant="secondary" leadingIcon={Share2} onClick={() => void navigator.share({ title: place.name, text }).catch(() => {})}>{t('location.share')}</Button>}
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
