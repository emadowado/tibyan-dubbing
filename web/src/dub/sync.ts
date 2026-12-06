/** Playhead scheduling for dubbed cues. Pure functions so the sync rules can be tested without a browser. */

export type DubCue = {
  id: number
  start: number
  end: number
  duck: boolean
  audioUrl: string | null
  tts: 'server' | 'browser' | 'none'
}

export function cueAt<T extends { start: number; end: number }>(cues: T[], time: number): T | null {
  return cues.find((c) => time >= c.start && time < c.end) ?? null
}

/** The cue whose synthetic voice should be playing at `time`. Quran cues (duck false) never dub. */
export function dubCue<T extends DubCue>(cues: T[], time: number): T | null {
  const cue = cueAt(cues, time)
  if (!cue || !cue.duck) return null
  if (cue.tts === 'none' && !cue.audioUrl) return null
  return cue
}

/**
 * Playback rate so the clip finishes near the cue end. Above 1.25 the caller
 * lets the clip finish or skips it rather than stretching further.
 */
export function rateFor(slotSec: number, audioSec: number, offsetSec: number): number {
  const remainSlot = Math.max(0.25, slotSec - offsetSec)
  const remainAudio = Math.max(0.25, audioSec - Math.min(offsetSec, audioSec))
  const ratio = remainAudio / remainSlot
  if (ratio <= 1.05) return 1
  return Math.min(1.25, ratio)
}

/** True when the playhead jumped far enough that the current dub must be restarted. */
export function seeked(previous: number, next: number): boolean {
  return Math.abs(next - previous) > 1.2
}
