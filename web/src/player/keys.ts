/** Player keyboard map (spec §6.9). Physical keys via `code`, so the same keys work on an Arabic keyboard layout,
 *  and ← is always backward / → forward in RTL and LTR (the timeline runs left → right in both). */
export type KeyAction = 'toggle' | 'back5' | 'fwd5' | 'back10' | 'fwd10' | 'volUp' | 'volDown' | 'captions' | 'mute' | 'fullscreen' | 'faster' | 'slower'

export function keyAction(e: { code: string; shiftKey: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }): KeyAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  if (e.shiftKey) return e.code === 'Period' ? 'faster' : e.code === 'Comma' ? 'slower' : null
  const map: Record<string, KeyAction> = {
    Space: 'toggle', KeyK: 'toggle', ArrowLeft: 'back5', ArrowRight: 'fwd5', KeyJ: 'back10', KeyL: 'fwd10',
    ArrowUp: 'volUp', ArrowDown: 'volDown', KeyC: 'captions', KeyM: 'mute', KeyF: 'fullscreen',
  }
  return map[e.code] ?? null
}

/** Playback speeds (prompt §6.2: 0.75–2×), shared by the speed button and Shift+>/<. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2]
/** Next speed up (+1) or down (−1), clamped to the list ends. */
export const stepSpeed = (rate: number, dir: 1 | -1) => {
  const i = SPEEDS.indexOf(rate)
  return SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 1 : i) + dir))]
}

