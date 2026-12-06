import { MARK } from './brand/paths'
import type { ComponentType, SVGProps } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cx } from '../lib/cx'

type SvgIconProps = SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string }
export type IconComponent = ComponentType<SvgIconProps>

type IconProps = SvgIconProps & {
  icon: IconComponent
  /** Mirror in RTL (spec §8.3): back/forward arrows, chevrons, send, undo/redo, reply, stepper and
   *  external-link arrows, sidebar collapse. Never: play/pause, clock/calendar, check, ×, search,
   *  gear, download/upload, volume, mic, logos, معاجم mark, arch. */
  mirror?: boolean
  /** "Filled" state (active tab, toggled icon button): a soft fill that keeps the outline readable. */
  filled?: boolean
}

/** Lucide icon at the spec stroke (1.75px, rounded caps), 24px default; decorative unless labelled. */
export function Icon({ icon: I, size = 24, mirror, filled, className, ...rest }: IconProps) {
  return (
    <I
      size={size}
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
      {...(filled && { fill: 'currentColor', fillOpacity: 0.22 })}
      className={cx('shrink-0', mirror && 'rtl:-scale-x-100', className)}
      {...rest}
    />
  )
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <Icon icon={LoaderCircle} size={size} className={cx('animate-spin', className)} />
}

const svg = (size: number | string = 24, rest: SvgIconProps) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, ...rest,
})

/** Custom معاجم mark: the four-point star from the brand pattern's negative space (four quarter-circle arcs). Never mirrored. */
export function MaajimMark({ size, ...rest }: SvgIconProps) {
  return (
    <svg {...svg(size, rest)}>
      <path d="M12 2A10 10 0 0 0 22 12A10 10 0 0 0 12 22A10 10 0 0 0 2 12A10 10 0 0 0 12 2Z" fill="currentColor" fillOpacity={0.22} />
    </svg>
  )
}

/** Lectures tab icon: a tile with the brand's quarter-circle corner and a play mark. Never mirrored. */
export function ArchPlay({ size, ...rest }: SvgIconProps) {
  return (
    <svg {...svg(size, rest)}>
      <path d="M4 20V11a7 7 0 0 1 7-7h9v16z" />
      <path d="M10.5 9.5v6l5-3z" />
    </svg>
  )
}

/** Empty/error-state illustration: the brand mark in a quiet tone (border-strong unless a class overrides it). */
export function ArchIllustration({ size = 96, className = 'text-border-strong' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={(size * MARK.h) / MARK.w} viewBox={`0 0 ${MARK.w} ${MARK.h}`} aria-hidden="true" focusable="false" className={className}>
      <path d={MARK.d} fill="currentColor" fillRule="evenodd" fillOpacity={0.5} />
    </svg>
  )
}
