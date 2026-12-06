import { BottomSheet, SegmentedControl } from '../components'
import { useLang } from '../i18n'
import { usePlayer } from './PlayerProvider'
import { captionStyle, type CaptionPrefs } from './prefs'

/** Caption appearance sheet (spec §6.5) with a live preview over a dark still; saved on the device. */
export function CaptionSettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useLang()
  const { captionPrefs: p, setCaptionPrefs } = usePlayer()
  const set = <K extends keyof CaptionPrefs>(k: K) => (v: string) => setCaptionPrefs({ ...p, [k]: k === 'size' ? Number(v) : v })
  return (
    <BottomSheet open={open} onClose={onClose} title={t('captions.title')} closeLabel={t('shell.close')}>
      <div className="space-y-5">
        <figure aria-label={t('captions.preview')} className={`relative flex h-36 justify-center overflow-hidden rounded-md bg-[#0B1917] p-4 ${p.position === 'top' ? 'items-start' : 'items-end'}`}>
          <p lang={lang} className={`max-w-[90%] rounded-xs px-2 text-center ${lang === 'ur' ? 'font-urdu' : ''}`} style={captionStyle(p, lang)}>
            {t('captions.sample')}
          </p>
        </figure>
        <SegmentedControl label={t('captions.size')} value={String(p.size)} onChange={set('size')}
          options={[['16', 'small'], ['20', 'medium'], ['26', 'large'], ['32', 'xlarge']].map(([v, k]) => ({ value: v, label: t(`captions.${k}`) }))} />
        <SegmentedControl label={t('captions.color')} value={p.color} onChange={set('color')}
          options={(['white', 'saffron'] as const).map((v) => ({ value: v, label: t(`captions.${v}`) }))} />
        <SegmentedControl label={t('captions.background')} value={p.bg} onChange={set('bg')}
          options={(['none', 'semi', 'solid'] as const).map((v) => ({ value: v, label: t(`captions.bg_${v}`) }))} />
        <SegmentedControl label={t('captions.position')} value={p.position} onChange={set('position')}
          options={(['bottom', 'top'] as const).map((v) => ({ value: v, label: t(`captions.${v}`) }))} />
      </div>
    </BottomSheet>
  )
}
