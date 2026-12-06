# Motion — تبيان

Apple HIG (Motion) on the web: motion explains a change, is brief, interruptible, and never the only signal.

## Tokens (`web/src/styles/tokens.css`)
Durations: `--motion-press` 100 · `--motion-fast` 120 · `--motion-base` 200 · `--motion-page` / `--motion-moderate` 280 ·
`--motion-sheet-in` / `--motion-slow` 360 · `--motion-sheet-out` 220 · `--motion-chart` 480 · `--motion-chart-line` 600 (the only one past 480) ·
`--motion-stagger` 24 per item · `--motion-skeleton` 1400.
Easing: `--ease-standard`, `--ease-enter`, `--ease-exit`, and the springs `--ease-spring-smooth` (pages, panels, sheets),
`--ease-spring-snappy` (press release, toggles), `--ease-spring-gentle` (gesture-driven results only). Springs are CSS
`linear()` with a `cubic-bezier` fallback. Distances `--motion-shift-sm` 8px, `--motion-shift-md` 24px; scales
`--motion-scale-press` 0.98, `--motion-scale-dialog` 0.96; `--dir` is +1 in LTR and −1 in RTL.

## Reduced motion — one place
`<html data-motion="reduce">` is set by the ThemeProvider from the OS setting or «تقليل الحركة». tokens.css then turns
shifts to 0, scales to 1, springs to `--ease-standard` and durations to 120ms, so every primitive becomes a short
cross-fade by itself. Skeletons stop shimmering, the hero light reveal is skipped, stagger is 0. `transition: none` is
never applied globally and `:focus-visible` is untouched. Low-power devices (≤2 GB memory or ≤2 cores) get
`data-motion="lite"`: no stagger, line charts fade instead of drawing.

## Primitives
CSS (`styles/motion.css`): `.m-fade`, `.m-rise`, `.m-scale-in`, `.m-page-peer|push|back`, `.m-press`, `.m-collapse`
(+ `data-open`), `.m-skeleton`, `.m-dim`, and the chart reveal set `.m-reveal` › `.m-reveal-bar|col|line|row|fade|donut`.
React (`lib/motion.tsx`): `useMotion()` → `{ reduced, lite, dir }`; `<PageTransition>` (wraps every route outlet:
deeper path = push from the inline-end, shallower or history back = back, same level = peer cross-fade + 8px rise; keyed
by path so a new navigation replaces the running one, nothing blocks input, no animation on first paint);
`<Reveal>` (once, on entering the viewport); `<Stagger>` (24ms, max 6); `<ChartReveal>` (once per chart; values are in
the DOM and the table view from the first frame; later data changes morph widths/heights instead of redrawing).

## Rules
- Animate only `transform` and `opacity` (plus `grid-template-rows` for disclosure, `stroke-dashoffset`/`clip-path` for charts).
- Never animate reading content: lecture text, transcripts, «الزبدة», معاجم answer text, captions, Quran text, table body text, a form being edited. Chrome moves; content does not.
- No splash, parallax, autoplay carousel, shake, count-up numbers, pulsing live dot, or blur animation. Loops: skeleton, spinner, typing dots only.
- Directions are logical: use `--dir`, never a bare `translateX(±n)`.
- Feature code never writes raw durations or easings: use a primitive or a token.

## Opting an element out
Leave the class off. For something inside an animated page that must not move (a live caption), it already does not:
only the page wrapper animates, and its children are static.

## Applied in the admin dashboards pass (M7)

- Accordions: every native `<details>` opens and closes with height through `::details-content` (Chromium ≥ 131);
  other browsers snap, which is the platform default. Duration `--motion-moderate`.
- Side navigation collapse: width and content padding move together on `--motion-moderate` / `--ease-standard`.
- Toasts enter on `--ease-spring-snappy`; dialogs and sheets use `.t-modal` / `.t-sheet` (enter 240/360ms, exit 180/220ms).
- Charts reveal once when scrolled into view (`ChartReveal`); grids and lists stagger by `--m-i`, capped.
- No raw durations in new code: everything reads a `--motion-*` token, so `data-motion="reduce"` shortens it in one place.
