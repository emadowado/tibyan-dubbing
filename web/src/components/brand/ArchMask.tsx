import type { ReactNode } from 'react'

/** Arch-top media mask (spec §1.7): clips children to the pointed-arch top, bottom corners 16px.
 *  Use on hero, lecture cards in horizontal rows, sheikh portraits, «الزبدة» share-card header.
 *  Not on admin tables, 56px list thumbnails (radius 12px) or dialogs. */
export function ArchMask({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`arch-mask ${className}`}>{children}</div>
}
