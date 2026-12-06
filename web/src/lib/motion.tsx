import { Children, cloneElement, isValidElement, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { cx } from './cx'

/* Motion primitives (docs/motion.md). The CSS lives in styles/motion.css; reduced motion is resolved once by the
   ThemeProvider into <html data-motion="reduce|lite">, so these components only add classes and never time anything. */

const root = () => document.documentElement
const subscribe = (cb: () => void) => {
  const o = new MutationObserver(cb)
  o.observe(root(), { attributes: true, attributeFilter: ['data-motion', 'dir'] })
  return () => o.disconnect()
}
const snap = () => `${root().dataset.motion ?? 'full'}|${root().dir || 'ltr'}`

/** `{ reduced, lite, dir }`: reactive to the OS setting, the in-app «تقليل الحركة» switch and the document direction. */
export function useMotion() {
  const [motion, dir] = useSyncExternalStore(subscribe, snap, () => 'full|ltr').split('|')
  return { reduced: motion === 'reduce', lite: motion === 'lite', dir: (dir === 'rtl' ? -1 : 1) as 1 | -1 }
}

export type PageKind = 'peer' | 'push' | 'back'
const depth = (p: string) => p.split('/').filter(Boolean).length

/** Kind of route change: deeper path = hierarchical push, shallower or history back = back, same level = peer. */
export function pageKind(prev: string, next: string, pop: boolean): PageKind {
  const a = depth(prev), b = depth(next)
  if (b > a) return 'push'
  if (b < a || pop) return 'back'
  return 'peer'
}

/** Route wrapper: animates only the page (chrome stays outside). Keyed by path, so a new navigation simply replaces the
    running animation: nothing waits for it, nothing blocks input. No animation on the first paint (no splash). */
export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  const { pathname } = useLocation()
  const pop = useNavigationType() === 'POP'
  const prev = useRef<string | null>(null)
  const kind = prev.current === null || prev.current === pathname ? null : pageKind(prev.current, pathname, pop)
  useEffect(() => { prev.current = pathname }, [pathname])
  return <div key={pathname} className={cx(kind && `m-page-${kind}`, className)}>{children}</div>
}

function useSeen<T extends Element>(once = true) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setSeen(true); if (once) io.disconnect() }
    }, { rootMargin: '0px 0px -10% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, once])
  return [ref, seen] as const
}

/** Element entrance (fade + 8px rise) once when it first enters the viewport. Never wrap text the visitor is reading. */
export function Reveal({ children, className, as: Tag = 'div', index = 0 }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'li'; index?: number }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  return <Tag ref={ref as never} className={cx(seen ? 'm-rise' : 'opacity-0 [[data-motion=reduce]_&]:opacity-100', className)} style={{ '--m-i': index } as CSSProperties}>{children}</Tag>
}

/** Staggered entrance of a list: 24ms per item, capped at 6 (the rest arrive with the 6th). */
export function Stagger({ children }: { children: ReactNode }) {
  return <>{Children.map(children, (c, i) => isValidElement(c)
    ? cloneElement(c as ReactElement<{ className?: string; style?: CSSProperties }>, {
      className: cx((c.props as { className?: string }).className, 'm-rise'),
      style: { ...(c.props as { style?: CSSProperties }).style, '--m-i': Math.min(i, 5) } as CSSProperties,
    })
    : c)}</>
}

/** Chart reveal: once per chart, when first visible. Inside, mark bars `.m-reveal-bar` (horizontal) / `.m-reveal-col`
    (vertical) with `--m-i`, lines `.m-reveal-line` + pathLength="1", grids `.m-reveal-row`, the rest `.m-reveal-fade`.
    Later data changes morph (width/height transitions) instead of redrawing from zero. */
export function ChartReveal({ children, className }: { children: ReactNode; className?: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  return <div ref={ref} className={cx('m-reveal', seen && 'm-on', className)}>{children}</div>
}

/** Low-power devices get data-motion="lite" (no stagger, no line draw); reduced motion always wins. */
export const lowPower = () => {
  const n = navigator as Navigator & { deviceMemory?: number }
  return (n.deviceMemory ?? 8) <= 2 || (n.hardwareConcurrency ?? 8) <= 2
}
