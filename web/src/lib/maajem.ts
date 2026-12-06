/** معاجم client (prompt §7.3): SSE over fetch (POST), device id + history, feedback. No policy lives here — the server
 *  classifies and answers; the browser only renders what it gets and never invents religious text. */

export type ResponseType =
  | 'greeting' | 'lesson_answer' | 'lesson_fatwa' | 'personal_fatwa' | 'not_found' | 'out_of_scope' | 'refused' | 'mixed'
  | 'summary' | 'quiz' | 'unavailable' | 'rate_limited'
export type ApiCitation = { lecture_id: number; lecture_title: string; start_seconds: number; segment_ids: number[]; excerpt: string | null }
export type Suggestion = { text: string; lecture_id: number | null }
export type ScopeOut = { type: 'all' | 'lecture'; lecture_id: number | null; lecture_title: string | null }
export type Meta = {
  conversation_id: string; response_type: ResponseType; lang: string; scope: ScopeOut
  rate_limit: { limit: number; remaining: number }; quiz_lecture_id: number | null
}
export type Done = { message_id: number; response_type: ResponseType; text?: string }
export type ChatEvent =
  | { event: 'meta'; data: Meta } | { event: 'delta'; data: { text: string } } | { event: 'citations'; data: ApiCitation[] }
  | { event: 'suggestions'; data: Suggestion[] } | { event: 'done'; data: Done } | { event: 'error'; data: { response_type: 'unavailable'; message: string } }

export class ChatHttpError extends Error {
  constructor(public status: number, public retryAfter: number | null) {
    super(`maajem ${status}`)
  }
}

/** Splits an SSE byte stream into events; returns the unparsed tail to prepend to the next chunk. */
export function parseSse(buffer: string): { events: ChatEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: ChatEvent[] = []
  for (const b of blocks) {
    let name = 'message'
    const data: string[] = []
    for (const line of b.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (data.length) events.push({ event: name, data: JSON.parse(data.join('\n')) } as ChatEvent)
  }
  return { events, rest }
}

const DEVICE_KEY = 'tibyan_maajem_device'
/** Anonymous random id for this device's history list. No account, no personal data. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return ''
  }
}
const deviceHeaders = (): Record<string, string> => { const d = deviceId(); return d ? { 'X-Maajem-Device': d } : {} }

export async function* chat(
  body: { query: string; conversation_id: string | null; scope: { type: 'all' } | { type: 'lecture'; lecture_id: number }; ui_language: string },
  signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const r = await fetch('/api/maajem/chat', {
    method: 'POST', signal, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...deviceHeaders() },
  })
  if (!r.ok || !r.body) {
    const ra = Number(r.headers.get('Retry-After'))
    throw new ChatHttpError(r.status, Number.isFinite(ra) && ra > 0 ? ra : null)
  }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const parsed = parseSse(rest + value)
    rest = parsed.rest
    yield* parsed.events
  }
}

export type HistoryItem = { id: string; title: string | null; created_at: string; scope: ScopeOut }
export type StoredMessage = { id: number; role: 'user' | 'assistant'; text: string; response_type: ResponseType | null; created_at: string; citations: ApiCitation[] }

async function call(path: string, init?: RequestInit) {
  const r = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...deviceHeaders(), ...init?.headers } })
  if (!r.ok) throw new ChatHttpError(r.status, null)
  return r.status === 204 ? null : r.json()
}
export const listHistory = (): Promise<HistoryItem[]> => call('/api/maajem/conversations')
export const loadConversation = (id: string): Promise<HistoryItem & { messages: StoredMessage[] }> => call(`/api/maajem/conversations/${encodeURIComponent(id)}`)
export const renameConversation = (id: string, title: string) => call(`/api/maajem/conversations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title }) })
export const deleteConversation = (id: string) => call(`/api/maajem/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const clearHistory = () => call('/api/maajem/conversations', { method: 'DELETE' })

export type FeedbackReason = 'inaccurate' | 'citation_mismatch' | 'not_answered' | 'other'
export const sendFeedback = (b: { conversation_id: string; message_id: number; kind: 'helpful' | 'not_helpful' | 'report'; reason?: FeedbackReason; text?: string }): Promise<{ reference_number: string }> =>
  call('/api/maajem/feedback', { method: 'POST', body: JSON.stringify(b) })

/** Draft kept on the device per scope (spec §5.2), also across a 429. */
const draftKey = (scope: string) => `tibyan_maajem_draft:${scope}`
export const loadDraft = (scope: string) => { try { return localStorage.getItem(draftKey(scope)) ?? '' } catch { return '' } }
export const saveDraft = (scope: string, v: string) => {
  try { if (v) localStorage.setItem(draftKey(scope), v); else localStorage.removeItem(draftKey(scope)) } catch { /* private mode */ }
}
