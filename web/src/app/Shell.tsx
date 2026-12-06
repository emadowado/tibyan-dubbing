import { PageTransition } from '../lib/motion'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Banner, BottomSheet, Button, ErrorState, BottomTabBar, ContentSkeleton, LanguageList, NAV_ITEMS, TopAppBar, UI_LANGUAGES, type NavItem } from '../components'
import { isLang, setLanguage, unsupportedQueryLang, useLang } from '../i18n'
import { useDelayed } from '../lib/useDelayed'
import { useOnline } from '../lib/useOnline'
import { RouteErrorBoundary } from './RouteErrorBoundary'
import { MiniPlayerHost, useMiniVisible } from '../player/MiniPlayerHost'

const NAV_KEYS = ['home', 'lectures', 'maajem', 'schedule'] as const

/** Route-chunk fallback: skeleton only after 300ms (prompt §5.2). */
function RouteFallback() {
  const { t } = useLang()
  const show = useDelayed(true)
  return show ? <ContentSkeleton shape="row" count={4} label={t('common.loading')} className="mx-auto max-w-content px-gutter py-6" /> : null
}

/** Offline / back-online system banner under the top bar (C-16). */
function ConnectionBanner() {
  const { t } = useLang()
  const online = useOnline()
  const [back, setBack] = useState(false)
  const was = useRef(online)
  useEffect(() => {
    if (online && !was.current) setBack(true)
    if (!online) setBack(false)
    was.current = online
  }, [online])
  if (!online) return <Banner kind="offline" message={t('banner.offline')} action={{ label: t('banner.retry'), onClick: () => location.reload() }} />
  if (back) return <Banner kind="online" message={t('banner.online')} onDismiss={() => setBack(false)} />
  return null
}

/** Visitor shell: skip link, top bar (desktop nav), banners, main, footer, 4-tab bottom bar (<1024px). */
export function Shell() {
  const { t, lang } = useLang()
  const navigate = useNavigate()
  const [langOpen, setLangOpen] = useState(unsupportedQueryLang)
  const { pathname, hash } = useLocation()
  const mini = useMiniVisible()
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0)
  }, [pathname, hash])
  // V-16: an unsupported ?lang= shows the sheet once, with the browser's language suggested first
  const suggested = navigator.languages.map((l) => l.slice(0, 2)).find(isLang)
  const languages = unsupportedQueryLang && suggested ? [...UI_LANGUAGES.filter((l) => l.code === suggested), ...UI_LANGUAGES.filter((l) => l.code !== suggested)] : UI_LANGUAGES
  const items: NavItem[] = useMemo(() => NAV_ITEMS.map((it, i) => ({ ...it, label: t(`nav.${NAV_KEYS[i]}`) })), [t])

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only z-banner rounded-sm bg-surface px-4 py-3 focus:not-sr-only focus:fixed focus:top-2 focus:start-2">
        {t('shell.skip')}
      </a>
      <TopAppBar
        items={items}
        labels={{
          home: t('shell.homeLink'), nav: t('nav.main'), search: t('shell.search'), searchPlaceholder: t('shell.searchPlaceholder'),
          clearSearch: t('shell.clearSearch'), language: t('shell.language'), settings: t('shell.settings'),
        }}
        onSearch={() => navigate('/lectures')}
        onSearchSubmit={(q) => navigate(q ? `/lectures?q=${encodeURIComponent(q)}` : '/lectures')}
        onLanguage={() => setLangOpen(true)}
        onSettings={() => navigate('/settings')}
      />
      <div className="sticky top-topbar z-banner">
        <ConnectionBanner />
      </div>
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <RouteErrorBoundary
          key={pathname}
          fallback={<ErrorState title={t('errors.screen')} action={<Button variant="secondary" onClick={() => location.reload()}>{t('common.retry')}</Button>} />}
        >
          <Suspense fallback={<RouteFallback />}>
            <PageTransition><Outlet /></PageTransition>
          </Suspense>
        </RouteErrorBoundary>
      </main>
      {/* room for the docked mini player so it never covers the end of the page */}
      {/* the معاجم page is a full-height chat with its composer pinned at the bottom: no page footer under it */}
      {pathname !== '/maajem' && <footer className={`border-t border-border-subtle ${mini ? 'pb-[calc(var(--tabbar-h)+var(--miniplayer-h)+env(safe-area-inset-bottom))] xl:pb-[calc(var(--miniplayer-h)+24px)]' : 'pb-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))] xl:pb-0'}`}>
        <nav aria-label={t('footer.label')} className="mx-auto flex max-w-content flex-wrap gap-x-4 px-gutter py-4 text-caption">
          <Link to="/settings#about" className="inline-flex min-h-touch min-w-[44px] items-center justify-center text-text-secondary">{t('footer.about')}</Link>
          <Link to="/settings#privacy" className="inline-flex min-h-touch min-w-[44px] items-center justify-center text-text-secondary">{t('footer.privacy')}</Link>
          <Link to="/watch" className="inline-flex min-h-touch min-w-[44px] items-center justify-center text-text-secondary">{t('footer.dub')}</Link>
          <Link to="/admin/login" className="inline-flex min-h-touch min-w-[44px] items-center justify-center text-text-tertiary">{t('footer.admin')}</Link>
        </nav>
      </footer>}
      <MiniPlayerHost />
      <BottomTabBar items={items} label={t('nav.main')} />
      <BottomSheet open={langOpen} onClose={() => setLangOpen(false)} title={t('shell.chooseLanguage')} closeLabel={t('shell.close')}>
        {unsupportedQueryLang && <p className="mb-4 text-body-sm text-text-secondary">{t('shell.unsupportedLanguage')}</p>}
        <LanguageList languages={languages} value={lang} label={t('shell.chooseLanguage')} onChange={(l) => { setLanguage(l); setLangOpen(false) }} />
      </BottomSheet>
    </div>
  )
}
