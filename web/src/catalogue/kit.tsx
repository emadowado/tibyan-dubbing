import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

/** One catalogue entry. Part B (C-20 … C-37) adds its own array and spreads it into registry.ts. */
export type CatalogueSection = { id: string; title: string; Demo: () => ReactNode }

/** A labelled specimen of one state. */
export function State({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <figure className={cx('flex min-w-0 flex-col gap-2', className)}>
      <figcaption className="text-caption text-text-tertiary">{label}</figcaption>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </figure>
  )
}

/** Grid of specimens. */
export function Specimens({ children, cols = 'md:grid-cols-2 xl:grid-cols-3' }: { children: ReactNode; cols?: string }) {
  return <div className={cx('grid gap-6', cols)}>{children}</div>
}

/** Reminder that pointer/keyboard states are live, not static. */
export const Interactive = ({ children = 'المرور والضغط والتركيز: جرّبها بالمؤشر أو بمفتاح Tab.' }: { children?: ReactNode }) => (
  <p className="text-caption text-text-tertiary">{children}</p>
)
