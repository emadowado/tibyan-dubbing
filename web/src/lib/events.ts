/** Anonymous usage events (prompt §9.2). Fire-and-forget; the device id is random, kept only in this browser and never tied to a person. */
// the last four are dropped by the server unless TIBYAN_TELEMETRY=true (admin prompt §4.6)
type Kind = 'play' | 'caption_select' | 'dubbing_select' | 'audio_only' | 'complete' | 'zubda_open' | 'clip_open' | 'quiz_result'

const deviceId = () => {
  try {
    let id = localStorage.getItem('tibyan_device')
    if (!id) { id = crypto.randomUUID().replace(/-/g, ''); localStorage.setItem('tibyan_device', id) }
    return id
  } catch { return undefined }
}

const sent = new Set<string>()

/** `play` is sent once per lecture per page session; the other kinds once per distinct (lecture, kind, lang). */
export function track(lectureId: number, type: Kind, lang?: string, score?: number) {
  const k = `${lectureId}:${type}:${lang ?? ''}`
  if (sent.has(k)) return
  sent.add(k)
  fetch('/api/events', {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lecture_id: lectureId, type, lang, score, device_id: deviceId() }),
  }).catch(() => undefined)
}
