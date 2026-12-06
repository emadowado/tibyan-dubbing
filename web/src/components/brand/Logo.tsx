import { MARK, WORD_AR, WORD_EN } from './paths'

type Shape = { w: number; h: number; d: string }

/** One brand shape (traced from «دليل الهوية البصرية») in the logo colour token, so it follows the theme. */
function Glyph({ shape, height }: { shape: Shape; height: number }) {
  return (
    <svg viewBox={`0 0 ${shape.w} ${shape.h}`} width={(height * shape.w) / shape.h} height={height} aria-hidden="true" focusable="false" className="shrink-0">
      <path d={shape.d} fill="var(--color-logo-arch)" fillRule="evenodd" />
    </svg>
  )
}

/** The mark: open book on a mushaf stand, built from quarter circles. Minimum 24px tall. */
export function LogoSymbol({ height = 40 }: { height?: number }) {
  return <Glyph shape={MARK} height={Math.max(height, 24)} />
}

type LogoProps = {
  /** horizontal (default, mark at inline-start), stacked («تِبيان» over «Tibyan» beside the mark), or symbol only */
  variant?: 'horizontal' | 'stacked' | 'symbol'
  /** mark height in px (min 24) */
  height?: number
  /** LTR contexts use the Latin wordmark «Tibyan» */
  latin?: boolean
  /** clear space of one eighth of the mark height on all sides */
  clearSpace?: boolean
  className?: string
}

export function Logo({ variant = 'horizontal', height = 40, latin = false, clearSpace = true, className }: LogoProps) {
  const h = Math.max(height, 24)
  return (
    <span
      role="img"
      dir={latin ? 'ltr' : undefined}
      aria-label={latin ? 'Tibyan' : 'تبيان'}
      className={className}
      style={{ display: 'inline-flex', alignItems: 'center', gap: h * 0.3, padding: clearSpace ? h / 8 : 0 }}
    >
      <LogoSymbol height={h} />
      {variant === 'horizontal' && <Glyph shape={latin ? WORD_EN : WORD_AR} height={latin ? h * 0.62 : h * 0.95} />}
      {variant === 'stacked' && (
        <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: h * 0.08 }}>
          <Glyph shape={WORD_AR} height={h * 0.62} />
          <Glyph shape={WORD_EN} height={h * 0.38} />
        </span>
      )}
    </span>
  )
}
