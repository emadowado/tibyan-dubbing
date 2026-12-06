import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, Calendar, Globe, House, Search, Settings } from 'lucide-react'
import { cx } from '../lib/cx'
import { LogoSymbol, Logo } from './brand/Logo'
import { IconButton } from './Button'
import { ArchPlay, Icon, MaajimMark, type IconComponent } from './Icon'
import { SearchField } from './SearchField'

export type NavItem = { to: string; label: string; icon: IconComponent }

/** The four visitor destinations, same order on the bottom bar and the desktop top nav (spec C-03/C-04, WCAG 3.2.6). */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'الرئيسية', icon: House },
  { to: '/lectures', label: 'المحاضرات', icon: ArchPlay },
  { to: '/maajem', label: 'معاجم', icon: MaajimMark },
  { to: '/schedule', label: 'الجدول', icon: Calendar },
]

// /lecture/:id belongs to the «المحاضرات» tab
const isActive = (to: string, path: string) =>
  to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`) || (to === '/lectures' && path.startsWith('/lecture/'))

type BottomTabBarProps = {
  items?: NavItem[]
  /** override the current path (defaults to the router location) */
  current?: string
  /** hidden in the fullscreen player and while the معاجم keyboard is open */
  hidden?: boolean
  /** 'fixed' in the app; 'static' for previews */
  position?: 'fixed' | 'static'
  label?: string
}

/** C-03 Bottom tab bar (visitor, <1024px): exactly 4 labelled tabs. */
export function BottomTabBar({ items = NAV_ITEMS, current, hidden, position = 'fixed', label = 'التنقل الرئيسي' }: BottomTabBarProps) {
  const location = useLocation()
  const path = current ?? location.pathname
  if (hidden) return null
  return (
    <nav
      aria-label={label}
      className={cx(
        'border-t border-border-subtle bg-surface shadow-1 pb-[env(safe-area-inset-bottom)]',
        position === 'fixed' ? 'fixed bottom-0 start-0 end-0 z-tabbar xl:hidden' : 'relative',
      )}
    >
      <ul className="flex h-tabbar">
        {items.map((it) => {
          const active = isActive(it.to, path)
          return (
            <li key={it.to} className="flex-1">
              <Link
                to={it.to}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  't-layer relative flex h-full min-w-16 flex-col items-center justify-center gap-0.5 text-caption',
                  'focus-visible:outline-offset-[-2px]',
                  active ? 'text-link' : 'text-text-tertiary',
                )}
              >
                {active && <span aria-hidden="true" className="absolute top-0 start-0 end-0 mx-auto h-[3px] w-6 rounded-pill bg-saffron" />}
                <Icon icon={it.icon} filled={active} />
                <span>{it.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

type TopAppBarProps = {
  /** page title (omit on home) */
  title?: string
  /** detail pages: back button replaces the symbol */
  backTo?: string
  backLabel?: string
  onSearch?: () => void
  onLanguage?: () => void
  onSettings?: () => void
  current?: string
  sticky?: boolean
  /** force the scrolled look (previews) */
  scrolled?: boolean
  /** translated nav items (same 4, same order) */
  items?: NavItem[]
  /** translated accessible labels; Arabic defaults */
  labels?: Partial<Record<'home' | 'nav' | 'search' | 'searchPlaceholder' | 'clearSearch' | 'language' | 'settings', string>>
  /** desktop search field submit */
  onSearchSubmit?: (query: string) => void
}

/** C-04 Top app bar: 56 mobile / 64 desktop; surface + elevation-1 after 8px scroll. */
export function TopAppBar({
  title, backTo, backLabel = 'رجوع', onSearch, onLanguage, onSettings, current, sticky = true, scrolled: forced,
  items = NAV_ITEMS, labels = {}, onSearchSubmit,
}: TopAppBarProps) {
  const L = { home: 'تبيان: الرئيسية', nav: 'التنقل الرئيسي', search: 'البحث', language: 'اللغة', settings: 'الإعدادات', ...labels }
  const location = useLocation()
  const path = current ?? location.pathname
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    if (!sticky) return
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [sticky])
  const raised = forced ?? scrolled

  return (
    <header
      className={cx(
        'flex h-topbar items-center gap-1 px-2 xl:gap-4 xl:px-gutter transition-[background-color,box-shadow] duration-fast',
        sticky && 'sticky top-0 z-topbar',
        raised ? 'bg-surface shadow-1 border-b border-border-subtle' : 'bg-canvas border-b border-transparent',
      )}
    >
      {/* mobile start: back or symbol */}
      <div className="flex items-center xl:hidden">
        {backTo ? (
          <Link to={backTo} aria-label={backLabel} className="t-layer inline-flex size-11 items-center justify-center rounded-pill text-text-primary">
            {/* ArrowLeft points "back" in LTR; mirrored it points right in RTL */}
            <Icon icon={ArrowLeft} mirror />
          </Link>
        ) : (
          <Link to="/" aria-label={L.home} className="inline-flex min-h-touch min-w-touch items-center justify-center">
            <LogoSymbol height={32} />
          </Link>
        )}
      </div>
      {title && <h1 className="min-w-0 truncate text-h3 xl:hidden">{title}</h1>}

      {/* desktop: lockup + the same 4 destinations */}
      <Link to="/" className="hidden min-h-touch items-center xl:inline-flex">
        <Logo height={36} clearSpace={false} />
      </Link>
      <nav aria-label={L.nav} className="hidden xl:block">
        <ul className="flex gap-1">
          {items.map((it) => {
            const active = isActive(it.to, path)
            return (
              <li key={it.to}>
                <Link
                  to={it.to}
                  aria-current={active ? 'page' : undefined}
                  className={cx('t-layer relative inline-flex min-h-touch items-center rounded-sm px-3 text-body-sm font-medium', active ? 'text-link' : 'text-text-secondary')}
                >
                  {it.label}
                  {active && <span aria-hidden="true" className="absolute bottom-1 start-0 end-0 mx-auto h-0.5 w-6 rounded-pill bg-saffron" />}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="flex-1" />
      <SearchField className="hidden w-80 xl:block" label={L.search} placeholder={labels.searchPlaceholder} clearLabel={labels.clearSearch} onSubmit={onSearchSubmit} />
      <IconButton icon={Search} label={L.search} onClick={onSearch} className="xl:hidden" />
      <IconButton icon={Globe} label={L.language} onClick={onLanguage} />
      <IconButton icon={Settings} label={L.settings} onClick={onSettings} />
    </header>
  )
}
