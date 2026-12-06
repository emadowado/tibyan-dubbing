import { useEffect, useState } from 'react'
import { SegmentedControl, Switch } from '../components'
import { useTheme } from '../theme/ThemeProvider'
import { SECTIONS } from './registry'

/** Dev-only component catalogue (/__catalogue): every component and state, with theme / contrast / motion / direction toggles. */
export default function Catalogue() {
  const { resolved, update } = useTheme()
  const [dir, setDir] = useState<'rtl' | 'ltr'>('rtl')

  // Direction is document-level (as the M3 language switch will be), so dialogs and toasts follow it too.
  useEffect(() => {
    const html = document.documentElement
    html.dir = dir
    html.lang = dir === 'rtl' ? 'ar' : 'en'
    return () => { html.dir = 'rtl'; html.lang = 'ar' }
  }, [dir])
  useEffect(() => { document.title = 'دليل المكوّنات · تبيان' }, [])

  return (
    <div className="min-h-screen pb-24">
      <header className="z-topbar border-b xl:sticky xl:top-0 border-border-subtle bg-surface shadow-1">
        <div className="mx-auto flex max-w-content flex-wrap items-end gap-x-6 gap-y-2 px-gutter py-3">
          <h1 className="me-auto text-h2 font-heading">دليل المكوّنات</h1>
          <SegmentedControl label="السمة" value={resolved.theme} onChange={(theme) => update({ theme })} className="w-44"
            options={[{ value: 'light', label: 'فاتح' }, { value: 'dark', label: 'داكن' }]} />
          <SegmentedControl label="الاتجاه" value={dir} onChange={setDir} className="w-48"
            options={[{ value: 'rtl', label: 'RTL ع' }, { value: 'ltr', label: 'LTR en' }]} />
          <Switch label="تباين عالٍ" checked={resolved.highContrast} onChange={(e) => update({ contrast: e.target.checked ? 'high' : 'normal' })} />
          <Switch label="تقليل الحركة" checked={resolved.reduceMotion} onChange={(e) => update({ motion: e.target.checked ? 'reduce' : 'normal' })} />
        </div>
      </header>

      <div className="mx-auto max-w-content px-gutter">
        <nav aria-label="المكوّنات" className="py-4">
          <ul className="flex flex-wrap gap-x-1">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="t-layer inline-flex min-h-touch items-center rounded-sm px-2 text-label text-link">{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="space-y-12">
          {SECTIONS.map(({ id, title, Demo }) => (
            <section key={id} id={id} aria-labelledby={`${id}-h`} className="space-y-4 xl:scroll-mt-40 border-t border-border-subtle pt-8">
              <h2 id={`${id}-h`} className="text-h2 font-heading">{title}</h2>
              <Demo />
            </section>
          ))}
        </main>
      </div>
    </div>
  )
}
