import { describe, expect, it } from 'vitest'
import { cueAt, dubCue, rateFor, seeked, type DubCue } from './sync'

const cues: DubCue[] = [
  { id: 1, start: 0, end: 4, duck: false, audioUrl: null, tts: 'none' },
  { id: 2, start: 4, end: 9, duck: true, audioUrl: '/a.mp3', tts: 'server' },
  { id: 3, start: 9, end: 12, duck: true, audioUrl: null, tts: 'browser' },
]

describe('dub sync', () => {
  it('picks the cue under the playhead and refuses to dub a Quran cue', () => {
    expect(cueAt(cues, 1)?.id).toBe(1)
    expect(dubCue(cues, 1)).toBeNull()
    expect(dubCue(cues, 5)?.id).toBe(2)
    expect(dubCue(cues, 10)?.tts).toBe('browser')
    expect(dubCue(cues, 20)).toBeNull()
  })

  it('caps the stretch and notices a seek', () => {
    expect(rateFor(5, 5, 0)).toBe(1)
    expect(rateFor(4, 6, 0)).toBe(1.25)
    expect(seeked(10, 10.4)).toBe(false)
    expect(seeked(10, 14)).toBe(true)
  })
})
