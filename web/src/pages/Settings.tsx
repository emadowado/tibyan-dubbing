import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button, ConfirmDialog, LanguageList, Select, Slider, Switch, ThemeControl } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { LANG_KEY, setLanguage, useLang } from '../i18n'
import { useApi, type LanguagesData } from '../lib/api'
import { LOCALE } from '../lib/format'
import { formatBytes, useSaved } from '../lib/offline'
import { SavedList } from './SavedList'
import { STORAGE_KEY, useTheme, type DisplayPrefs } from '../theme/ThemeProvider'
import { CaptionSettingsSheet } from '../player/CaptionSettings'
import { CAPTION_LANG_KEY, CAPTION_PREFS_KEY } from '../player/prefs'

const SIZES: DisplayPrefs['textSize'][] = [100, 115, 130]

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-[calc(var(--topbar-h)+8px)] space-y-3">
      <h2 id={`${id}-h`} className="text-h3">{title}</h2>
      <div className="space-y-4 rounded-lg bg-surface p-4 shadow-0">{children}</div>
    </section>
  )
}

function CaptionLanguage() {
  const { t } = useLang()
  const { data } = useApi<LanguagesData>('/api/languages')
  const [value, setValue] = useState(() => localStorage.getItem(CAPTION_LANG_KEY) ?? '')
  return (
    <Select
      label={t('settings.captionLanguage')}
      helper={t('settings.captionLanguageHelp')}
      value={value}
      onChange={(e) => {
        setValue(e.target.value)
        if (e.target.value) localStorage.setItem(CAPTION_LANG_KEY, e.target.value)
        else localStorage.removeItem(CAPTION_LANG_KEY)
      }}
    >
      <option value="">{t('settings.captionNone')}</option>
      {/* only languages with published tracks (prompt §14.7) */}
      {data?.captions.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.native_name}</option>)}
    </Select>
  )
}

function Downloads() {
  const { t, lang } = useLang()
  const items = useSaved()
  if (!items.length) return <p className="text-body-sm text-text-secondary">{t('settings.downloadsEmpty')}</p>
  return (
    <>
      <p className="text-body-sm text-text-secondary">{t('settings.downloadsBody')}</p>
      <SavedList removable />
      <p className="text-caption text-text-secondary">{t('settings.downloadsTotal', { size: formatBytes(items.reduce((n, x) => n + x.bytes, 0), LOCALE[lang]) })}</p>
      <p className="text-caption text-text-tertiary">{t('offline.needsApp')}</p>
    </>
  )
}

export default function Settings() {
  const { t, lang } = useLang()
  usePageTitle(t('settings.title'))
  const { hash } = useLocation()
  const prefs = useTheme()
  const [confirm, setConfirm] = useState(false)
  const [captionSheet, setCaptionSheet] = useState(false)

  // footer links land on #about / #privacy
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  const clearDevice = () => {
    for (const k of [STORAGE_KEY, LANG_KEY, CAPTION_LANG_KEY, CAPTION_PREFS_KEY]) localStorage.removeItem(k)
    location.assign('/settings')
  }

  return (
    <div className="mx-auto max-w-reading space-y-8 px-gutter py-6">
      <h1 className="text-h1">{t('settings.title')}</h1>

      <Group id="language" title={t('settings.language')}>
        <LanguageList value={lang} label={t('settings.uiLanguage')} onChange={setLanguage} />
        <CaptionLanguage />
      </Group>

      <Group id="appearance" title={t('settings.appearance')}>
        <ThemeControl label={t('settings.theme')} labels={[t('settings.themeAuto'), t('settings.themeLight'), t('settings.themeDark')]} />
      </Group>

      <Group id="accessibility" title={t('settings.accessibility')}>
        <Slider
          label={t('settings.textSize')}
          value={SIZES.indexOf(prefs.textSize)}
          min={0}
          max={2}
          step={1}
          format={(i) => new Intl.NumberFormat(LOCALE[lang], { style: 'percent' }).format(SIZES[i] / 100)}
          onChange={(i) => prefs.update({ textSize: SIZES[i] })}
        />
        <Switch label={t('settings.highContrast')} checked={prefs.resolved.highContrast} onChange={(e) => prefs.update({ contrast: e.target.checked ? 'high' : 'normal' })} className="w-full" />
        <Switch label={t('settings.reduceMotion')} checked={prefs.resolved.reduceMotion} onChange={(e) => prefs.update({ motion: e.target.checked ? 'reduce' : 'normal' })} className="w-full" />
        <div>
          <Switch label={t('settings.readableFont')} checked={prefs.readableFont} onChange={(e) => prefs.update({ readableFont: e.target.checked })} className="w-full" />
          <p className="text-caption text-text-tertiary">{t('settings.readableFontHelp')}</p>
        </div>
        <Button variant="secondary" onClick={() => setCaptionSheet(true)}>{t('captions.title')}</Button>
      </Group>

      <Group id="downloads" title={t('settings.downloads')}>
        <Downloads />
      </Group>

      <Group id="install" title={t('settings.install')}>
        <p className="text-body-sm text-text-secondary">{t('settings.installIos')}</p>
        <p className="text-body-sm text-text-secondary">{t('settings.installOther')}</p>
      </Group>

      <Group id="privacy" title={t('settings.privacy')}>
        <p className="text-body-sm text-text-secondary">{t('settings.privacyBody')}</p>
        <Button variant="secondary" onClick={() => setConfirm(true)}>{t('settings.clearData')}</Button>
      </Group>

      <Group id="about" title={t('settings.about')}>
        <p className="text-body-sm text-text-secondary">{t('settings.aboutBody')}</p>
        <Link to="/admin/login" className="inline-flex min-h-touch items-center text-caption text-text-tertiary">{t('footer.admin')}</Link>
      </Group>

      <CaptionSettingsSheet open={captionSheet} onClose={() => setCaptionSheet(false)} />
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={clearDevice}
        title={t('settings.clearTitle')}
        body={t('settings.clearBody')}
        confirmLabel={t('settings.clearConfirm')}
        cancelLabel={t('common.cancel')}
        danger
      />
    </div>
  )
}
