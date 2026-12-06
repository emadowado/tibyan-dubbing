import { describe, expect, it } from 'vitest'
import { parseSse } from './maajem'

describe('parseSse', () => {
  it('parses complete events and keeps the unfinished tail', () => {
    const a = parseSse('event: meta\ndata: {"conversation_id":"c1","response_type":"greeting"}\n\nevent: delta\ndata: {"text":"وعلي')
    expect(a.events).toEqual([{ event: 'meta', data: { conversation_id: 'c1', response_type: 'greeting' } }])
    const b = parseSse(a.rest + 'كم السلام"}\n\nevent: done\ndata: {"message_id":3,"response_type":"greeting"}\n\n')
    expect(b.events.map((e) => e.event)).toEqual(['delta', 'done'])
    expect(b.events[0].data).toEqual({ text: 'وعليكم السلام' })
    expect(b.rest).toBe('')
  })
  it('handles CRLF line endings', () => {
    expect(parseSse('event: citations\r\ndata: []\r\n\r\n').events).toEqual([{ event: 'citations', data: [] }])
  })
})
