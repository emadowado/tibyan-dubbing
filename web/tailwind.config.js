/** Tailwind reads every design value from the CSS variables in src/styles/tokens.css,
 *  so light / dark / high-contrast switch by html attributes without extra classes. */
import plugin from 'tailwindcss/plugin'

const v = (name) => `var(--${name})`
const map = (prefix, keys) => Object.fromEntries(keys.map((k) => [k, v(`${prefix}-${k}`)]))

const colorKeys = [
  'canvas', 'surface', 'surface-raised', 'surface-sunken', 'surface-tint', 'surface-saffron-tint',
  'text-primary', 'text-secondary', 'text-tertiary', 'text-disabled', 'text-inverse',
  'border-subtle', 'border-strong',
  'primary', 'primary-hover', 'primary-pressed', 'primary-soft', 'on-primary', 'link',
  'saffron', 'saffron-text', 'on-saffron', 'secondary',
  'success', 'success-tint', 'warning', 'warning-tint', 'error', 'error-tint', 'on-error',
  'info', 'info-tint', 'live', 'live-tint', 'live-text', 'on-live', 'example', 'example-tint',
  'focus', 'logo-arch', 'logo-beam', 'on-scrim', 'caption-bg', 'caption-text',
  'viz-1', 'viz-2', 'viz-3', 'viz-4', 'viz-5', 'viz-6',
  'seq-1', 'seq-2', 'seq-3', 'seq-4', 'seq-5', 'seq-6',
  'on-seq-1', 'on-seq-2', 'on-seq-3', 'on-seq-4', 'on-seq-5', 'on-seq-6',
  'div-negative', 'div-neutral', 'div-positive',
]

const typeKeys = ['display-lg', 'display', 'h1', 'h2', 'h3', 'body-lg', 'body', 'body-sm', 'label', 'caption', 'quran', 'admin-table', 'admin-kpi']
const spaceKeys = ['0', '1', '2', '3', '4', '5', '6', '8', '10', '12', '16', '20', '24']

/** @type {import('tailwindcss').Config} */
export default {
  // the dev-only catalogue's demo classes stay out of the production CSS
  content: ['./index.html', './src/**/*.{ts,tsx}', ...(process.env.NODE_ENV === 'production' ? ['!./src/catalogue/**'] : [])],
  darkMode: ['selector', '[data-theme="dark"]'],
  // spec §3: hover styles only on pointer devices
  future: { hoverOnlyWhenSupported: true },
  theme: {
    // replaced (not extended): only spec values exist, so nothing below 13px is possible
    screens: { sm: '390px', md: '600px', lg: '768px', xl: '1024px', '2xl': '1280px', '3xl': '1440px' },
    colors: { transparent: 'transparent', current: 'currentColor', inherit: 'inherit', ...map('color', colorKeys) },
    fontSize: Object.fromEntries(
      typeKeys.map((k) => [k, [v(`text-${k}`), { lineHeight: v(`leading-${k}`), fontWeight: v(`weight-${k}`) }]]),
    ),
    fontFamily: {
      body: v('font-body'), heading: v('font-heading'), display: v('font-display'),
      'ui-ar': v('font-ui-ar'), 'ui-latin': v('font-ui-latin'), urdu: v('font-urdu'),
      quran: v('font-quran'), mono: v('font-mono'),
    },
    borderRadius: { none: '0', ...map('radius', ['xs', 'sm', 'md', 'lg', 'xl', 'pill', 'thumb']), full: v('radius-pill') },
    boxShadow: { none: 'none', ...map('elevation', ['0', '1', '2', '3']) },
    zIndex: map('z', ['base', 'sticky', 'topbar', 'tabbar', 'miniplayer', 'popover', 'sheet-scrim', 'sheet', 'dialog-scrim', 'dialog', 'toast', 'banner']),
    transitionDuration: { ...map('motion', ['instant', 'fast', 'base', 'moderate', 'slow', 'sheet-out']), DEFAULT: v('motion-fast') },
    transitionTimingFunction: { ...map('ease', ['standard', 'enter', 'exit', 'linear']), DEFAULT: v('ease-standard') },
    extend: {
      spacing: {
        ...map('space', spaceKeys),
        gutter: v('page-gutter'), touch: v('touch-min'), topbar: v('topbar-h'), tabbar: v('tabbar-h'),
        miniplayer: v('miniplayer-h'), sidenav: v('sidenav-w'), 'sidenav-collapsed': v('sidenav-w-collapsed'),
      },
      maxWidth: { content: v('content-max'), reading: v('reading-width') },
      minHeight: { touch: v('touch-min') },
      minWidth: { touch: v('touch-min') },
    },
  },
  plugins: [
    // `reduced:` = OS prefers-reduced-motion OR the in-app «تقليل الحركة» toggle (both set data-motion)
    plugin(({ addVariant }) => {
      addVariant('reduced', ':is([data-motion="reduce"] &)')
      addVariant('hc', ':is([data-contrast="high"] &)')
    }),
  ],
}
