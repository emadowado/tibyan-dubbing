import { PageTransition } from '../lib/motion'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity, BookOpen, ChartColumn, Contrast, Globe, Languages, LayoutDashboard, LogOut, Menu, Moon, PanelRightClose, Search, Settings, Sun, X } from 'lucide-react'
import { Banner, Button, CommandMenu, ContentSkeleton, EmptyState, IconButton, Logo, LogoSymbol, MaajimMark, useCommandShortcut, type Command, type IconComponent } from '../components'
import { useModal } from '../components/Dialog'
import { setLanguage } from '../i18n'
import { cx } from '../lib/cx'
import { useTheme } from '../theme/ThemeProvider'
import { AuthProvider, useAuth, type Cap } from './api'
import { useAT, type AKey } from './i18n'
import { Gate, Page, Unauthorized } from './ui'
import { ANALYTICS_TABS, MAAJEM_TABS } from './dash'

// One admin chunk (lazy from App.tsx), screens split again so the shell paints first.
const Login = lazy(() => import('./pages/Login'))
const Overview = lazy(() => import('./pages/Overview'))
const Lectures = lazy(() => import('./pages/Lectures'))
const LectureEditor = lazy(() => import('./pages/LectureEditor'))
const LanguagesQueue = lazy(() => import('./pages/Languages'))
const Review = lazy(() => import('./pages/Review'))
const Maajem = lazy(() => import('./pages/Maajem'))
const Analytics = lazy(() => import('./pages/Analytics'))
const AnalyticsReport = lazy(() => import('./pages/AnalyticsReport'))
const DubAnalytics = lazy(() => import('./pages/DubAnalytics'))
const Performance = lazy(() => import('./pages/Performance'))
const ControlRoom = lazy(() => import('./pages/ControlRoom'))
const KnowledgeMap = lazy(() => import('./pages/KnowledgeMap'))
const KnowledgeSearch = lazy(() => import('./pages/KnowledgeSearch'))
const Staff = lazy(() => import('./pages/Staff'))
const Health = lazy(() => import('./pages/Health'))
const Account = lazy(() => import('./pages/Staff').then((m) => ({ default: m.Account })))

type Item = { to: string; key: AKey; icon: IconComponent; cap: Cap; mobile?: AKey }
const NAV: Item[] = [
  { to: '/admin', key: 'nav.overview', icon: LayoutDashboard, cap: 'overview', mobile: 'nav.overview' },
  { to: '/admin/lectures', key: 'nav.lectures', icon: BookOpen, cap: 'content_view', mobile: 'nav.lecturesShort' },
  { to: '/admin/languages', key: 'nav.languages', icon: Languages, cap: 'languages', mobile: 'nav.languagesShort' },
  { to: '/admin/maajem', key: 'nav.maajem', icon: MaajimMark as IconComponent, cap: 'maajem_view' },
  { to: '/admin/analytics', key: 'nav.analytics', icon: ChartColumn, cap: 'analytics_view', mobile: 'nav.analyticsShort' },
  { to: '/admin/health', key: 'nav.health', icon: Activity, cap: 'health_view' },
  { to: '/admin/settings', key: 'nav.settings', icon: Settings, cap: 'staff' },
]

const fallback = <ContentSkeleton shape="table" className="p-6" />

const SUB_PAGES = [...ANALYTICS_TABS, ...MAAJEM_TABS].filter((i) => !('end' in i))

export default function AdminApp() {
  const { lang } = useAT()
  // the admin portal is Arabic + English (§12): its document language follows that choice
  useEffect(() => {
    const d = document.documentElement
    const prev = [d.lang, d.dir]
    d.lang = lang
    d.dir = lang === 'ar' ? 'rtl' : 'ltr'
    return () => { [d.lang, d.dir] = prev }
  }, [lang])
  return (
    <AuthProvider>
      <Suspense fallback={fallback}>
        <Routes>
          <Route path="login" element={<Login />} />
          <Route element={<RequireAuth />}>
            <Route index element={<Gate cap="overview"><Overview /></Gate>} />
            <Route path="lectures" element={<Gate cap="content_view"><Lectures /></Gate>} />
            <Route path="lectures/new" element={<Gate cap="content_edit"><LectureEditor /></Gate>} />
            <Route path="lectures/:id" element={<Gate cap="content_view"><LectureEditor /></Gate>} />
            <Route path="languages" element={<Gate cap="languages"><LanguagesQueue /></Gate>} />
            <Route path="languages/:lectureId/:lang" element={<Gate cap="languages"><Review /></Gate>} />
            <Route path="maajem" element={<Gate cap="maajem_view"><Maajem /></Gate>} />
            <Route path="maajem/knowledge-map" element={<Gate cap="maajem_view"><KnowledgeMap /></Gate>} />
            <Route path="maajem/knowledge-search" element={<Gate cap="maajem_view"><KnowledgeSearch /></Gate>} />
            <Route path="analytics" element={<Gate cap="analytics_view"><Analytics /></Gate>} />
            <Route path="analytics/report" element={<Gate cap="analytics_view"><AnalyticsReport /></Gate>} />
            <Route path="analytics/dubbing" element={<Gate cap="analytics_view"><DubAnalytics /></Gate>} />
            <Route path="analytics/performance" element={<Gate cap="analytics_view"><Performance /></Gate>} />
            <Route path="analytics/control-room" element={<Gate cap="analytics_view"><ControlRoom /></Gate>} />
            <Route path="health" element={<Gate cap="health_view"><Health /></Gate>} />
            <Route path="settings" element={<Gate cap="staff"><Staff /></Gate>} />
            <Route path="account" element={<Account />} />
            <Route path="unauthorized" element={<Unauthorized />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </AuthProvider>
  )
}

function NotFound() {
  const { t } = useAT()
  return <Page title={t('notFound')}><EmptyState title={t('notFound')} action={<Link className="text-link underline" to="/admin">{t('unauth.back')}</Link>} /></Page>
}

function RequireAuth() {
  const { me, loading } = useAuth()
  const loc = useLocation()
  if (loading) return fallback
  if (!me) return <Navigate to={`/admin/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <AdminShell />
}

const ROLE_KEY = (r: string) => `role.${r}` as AKey

function ThemeButton() {
  const { t } = useAT()
  const { theme, update } = useTheme()
  const next = { auto: 'light', light: 'dark', dark: 'auto' } as const
  const icon = { auto: Contrast, light: Sun, dark: Moon }[theme]
  return <IconButton icon={icon} label={t('theme.label', { mode: t(`theme.${theme}` as AKey) })} onClick={() => update({ theme: next[theme] })} />
}

function NavList({ items, collapsed, onNavigate }: { items: Item[]; collapsed?: boolean; onNavigate?: () => void }) {
  const { t } = useAT()
  return (
    <ul className="space-y-1">
      {items.map((it) => (
        <li key={it.to}>
          <NavLink
            to={it.to}
            end={it.to === '/admin'}
            onClick={onNavigate}
            title={collapsed ? t(it.key) : undefined}
            aria-label={collapsed ? t(it.key) : undefined}
            className={({ isActive }) => cx(
              't-layer flex min-h-touch items-center gap-3 rounded-sm px-3 text-body-sm',
              collapsed && 'justify-center px-0',
              isActive ? 'bg-primary-soft font-semibold text-link' : 'text-text-secondary',
            )}
          >
            <it.icon size={20} aria-hidden="true" className="shrink-0" />
            {!collapsed && <span>{t(it.key)}</span>}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

function AdminShell() {
  const { t, lang } = useAT()
  const { me, can, signOut } = useAuth()
  const nav = useNavigate()
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [cmd, setCmd] = useState(false)
  useCommandShortcut(() => setCmd((x) => !x))
  const drawerModal = useModal(drawer, () => setDrawer(false))
  useEffect(() => setDrawer(false), [pathname])
  const items = NAV.filter((i) => can(i.cap))
  // bottom bar: the role's 4 most-used: preferred (mobile label) items first, then the rest, in nav order
  const preferred = items.filter((i) => i.mobile)
  const bar = items.filter((i) => i.mobile || items.filter((x) => !x.mobile).indexOf(i) < 4 - preferred.length)
  const current = [...NAV].reverse().find((i) => pathname === i.to || (i.to !== '/admin' && pathname.startsWith(i.to)))
  const out = () => void signOut().then(() => nav('/admin/login'))
  // ⌘K also reaches the sub-pages (the nav shows only the section)
  const commands: Command[] = useMemo(() => [...items, ...SUB_PAGES.filter((i) => can(i.cap))]
    .map((i) => ({ id: i.to, label: t(i.key), onSelect: () => nav(i.to) })), [items, can, t, nav])
  const user = me!.user

  const footer = (small?: boolean) => (
    <div className={cx('space-y-2 border-t border-border-subtle pt-3', small && 'text-center')}>
      {!small && (
        <div className="px-3">
          <Link to="/admin/account" className="block truncate text-body-sm font-semibold underline-offset-4 hover:underline">{user.name}</Link>
          <p className="text-caption text-text-tertiary">{t(ROLE_KEY(user.role))}</p>
        </div>
      )}
      <button type="button" onClick={out} aria-label={small ? t('nav.logout') : undefined} title={small ? t('nav.logout') : undefined}
        className={cx('t-layer flex min-h-touch w-full items-center gap-3 rounded-sm px-3 text-body-sm text-text-secondary', small && 'justify-center px-0')}>
        <LogOut size={20} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
        {!small && t('nav.logout')}
      </button>
    </div>
  )

  return (
    <div className="min-h-screen bg-canvas">
      <a href="#admin-main" className="sr-only z-banner rounded-sm bg-surface px-4 py-3 focus:not-sr-only focus:fixed focus:top-2 focus:start-2 print:hidden">{t('skip')}</a>
      {/* side nav: 72px tablet, 264px (collapsible) desktop, hidden on mobile */}
      <aside aria-label={t('nav.label')}
        className={cx('fixed inset-y-0 start-0 z-topbar hidden flex-col overflow-hidden border-e border-border-subtle bg-surface p-3 transition-[width] duration-moderate ease-standard lg:flex print:!hidden',
          collapsed ? 'w-sidenav-collapsed' : 'w-sidenav-collapsed xl:w-sidenav')}>
        <div className={cx('mb-4 flex min-h-touch items-center gap-2', collapsed ? 'justify-center' : 'justify-center xl:justify-start xl:px-2')}>
          <LogoSymbol height={30} />
          <span className={cx('text-h3', collapsed ? 'sr-only' : 'sr-only xl:not-sr-only')}>{t('portal')}</span>
        </div>
        <nav aria-label={t('nav.label')} className="flex-1 overflow-y-auto">
          <div className="xl:hidden"><NavList items={items} collapsed /></div>
          <div className="hidden xl:block"><NavList items={items} collapsed={collapsed} /></div>
        </nav>
        <div className="xl:hidden">{footer(true)}</div>
        <div className="hidden xl:block">{footer(collapsed)}</div>
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-pressed={collapsed}
          className="t-layer mt-2 hidden min-h-touch items-center justify-center rounded-sm text-text-secondary xl:flex" aria-label={t(collapsed ? 'nav.expand' : 'nav.collapse')}>
          <PanelRightClose size={20} aria-hidden="true" className={cx(collapsed ? 'rtl:-scale-x-100' : 'ltr:-scale-x-100')} />
        </button>
      </aside>

      <div className={cx('flex min-h-screen flex-col pb-[calc(64px+env(safe-area-inset-bottom))] transition-[padding] duration-moderate ease-standard lg:pb-0 lg:ps-sidenav-collapsed print:!p-0', !collapsed && 'xl:ps-sidenav')}>
        <header className="sticky top-0 z-topbar flex h-topbar print:hidden items-center gap-2 border-b border-border-subtle bg-surface px-2 lg:px-6">
          <IconButton icon={Menu} label={t('nav.menu')} className="lg:hidden" onClick={() => setDrawer(true)} />
          <nav aria-label={t('breadcrumb')} className="min-w-0 flex-1">
            <ol className="flex items-center gap-2 truncate text-body-sm text-text-secondary">
              <li><Link to="/admin" className="inline-flex min-h-touch items-center">{t('portal')}</Link></li>
              {current && current.to !== '/admin' && <li aria-hidden="true">/</li>}
              {current && current.to !== '/admin' && <li className="truncate font-semibold text-text-primary" aria-current="page">{t(current.key)}</li>}
            </ol>
          </nav>
          <Button variant="ghost" size="sm" leadingIcon={Search} onClick={() => setCmd(true)} aria-keyshortcuts="Control+K Meta+K">
            <span className="hidden md:inline">{t('search')}</span><span className="sr-only md:hidden">{t('search')}</span>
          </Button>
          <IconButton icon={Globe} label={lang === 'ar' ? 'English' : 'العربية'} onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
          <ThemeButton />
        </header>
        {me!.demo && <div className="sticky top-topbar z-banner print:hidden"><Banner kind="demo" message={t('demo')} /></div>}
        <main id="admin-main" tabIndex={-1} className="flex-1 px-gutter py-6 focus:outline-none lg:px-6 print:!p-0">
          <Suspense fallback={fallback}><PageTransition><Outlet /></PageTransition></Suspense>
        </main>
      </div>

      {/* mobile: bottom bar with the 4 most-used */}
      <nav aria-label={t('nav.quick')} className="fixed inset-x-0 bottom-0 z-tabbar border-t border-border-subtle bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:!hidden">
        <ul className="flex">
          {bar.map((i) => (
            <li key={i.to} className="flex-1">
              <NavLink to={i.to} end={i.to === '/admin'} className={({ isActive }) => cx('flex h-16 flex-col items-center justify-center gap-1 text-caption', isActive ? 'font-semibold text-link' : 'text-text-secondary')}>
                <i.icon size={22} aria-hidden="true" />
                {t(i.mobile ?? i.key)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <dialog {...drawerModal} aria-label={t('nav.label')}
        className="t-modal !m-0 h-full max-h-none w-[min(320px,85vw)] border-0 bg-surface p-0 text-text-primary shadow-3 open:flex open:flex-col">
        <div className="flex items-center gap-2 border-b border-border-subtle p-3">
          <Logo variant="horizontal" height={28} />
          <span className="flex-1" />
          <IconButton icon={X} label={t('close')} onClick={() => setDrawer(false)} tooltip={false} />
        </div>
        <div className="flex-1 overflow-y-auto p-3"><NavList items={items} onNavigate={() => setDrawer(false)} /></div>
        <div className="p-3">{footer()}</div>
      </dialog>
      <CommandMenu open={cmd} onClose={() => setCmd(false)} groups={[{ label: t('nav.label'), items: commands }]} placeholder={t('searchPlaceholder')} />
    </div>
  )
}
