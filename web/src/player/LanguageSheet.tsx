import { useId } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { BottomSheet, Icon, Switch } from '../components'
import { useLang } from '../i18n'
import { cx } from '../lib/cx'
import { langName } from './langName'
import { usePlayer } from './PlayerProvider'

type Row = { value: string; label: string; lang?: string }

/** One radio group drawn as a row list (same look as C-35): one row per language, native name first. */
function RowGroup({ legend, rows, value, onChange }: { legend: string; rows: Row[]; value: string; onChange: (v: string) => void }) {
  const name = useId()
  return (
    <fieldset>
      <legend className="mb-1.5 text-label text-text-secondary">{legend}</legend>
      <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
        {rows.map((r) => {
          const on = r.value === value
          return (
            <label key={r.value} className="t-layer flex min-h-14 cursor-pointer items-center gap-3 px-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-focus">
              <input type="radio" name={name} value={r.value} checked={on} onChange={() => onChange(r.value)} className="sr-only" />
              <span lang={r.lang} className={cx('min-w-0 flex-1 text-body', on && 'font-semibold')}>{r.label}</span>
              {on && <Icon icon={Check} className="text-link" />}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** «اللغة والصوت» (spec §6.4): audio (original + published dubs) and captions (off, Arabic transcript, published
 *  translations). Visitors only ever get published languages from the API, so nothing "coming soon" is listed. */
export function LanguageSheet({ open, onClose, onAppearance }: { open: boolean; onClose: () => void; onAppearance: () => void }) {
  const { t } = useLang()
  const p = usePlayer()
  const l = p.lecture
  if (!l) return null
  const audio: Row[] = [
    { value: 'ar', label: t('langSheet.original', { name: langName('ar') }), lang: 'ar' },
    ...l.dubbing.map((d) => ({ value: d.code, label: langName(d.code), lang: d.code })),
  ]
  const caps: Row[] = [
    { value: '', label: t('langSheet.off') },
    ...l.language_tracks.filter((x) => x.captions).map((x) => ({
      value: x.code, lang: x.code, label: x.code === 'ar' ? t('langSheet.transcriptOf', { name: langName('ar') }) : langName(x.code),
    })),
  ]
  return (
    <BottomSheet open={open} onClose={onClose} title={t('langSheet.title')} closeLabel={t('shell.close')}>
      <div className="space-y-6">
        {audio.length > 1 && (
          <div className="space-y-2">
            <RowGroup legend={t('langSheet.audio')} rows={audio} value={p.audioLang} onChange={p.setAudioLang} />
            {p.audioLang !== 'ar' && (
              <Switch label={t('langSheet.keepOriginal')} checked={p.keepOriginal} onChange={(e) => p.setKeepOriginal(e.target.checked)} className="w-full" />
            )}
          </div>
        )}
        {caps.length > 1 ? (
          <RowGroup legend={t('langSheet.captions')} rows={caps} value={p.captionLang ?? ''} onChange={(v) => p.setCaptionLang(v || null)} />
        ) : (
          <p className="text-body-sm text-text-secondary">{t('langSheet.noCaptions')}</p>
        )}
        <button type="button" onClick={onAppearance} className="t-layer flex min-h-touch w-full items-center gap-2 rounded-sm px-1 text-start text-body-sm text-link">
          <span className="flex-1">{t('captions.title')}</span>
          <Icon icon={ChevronRight} size={20} mirror />
        </button>
      </div>
    </BottomSheet>
  )
}
