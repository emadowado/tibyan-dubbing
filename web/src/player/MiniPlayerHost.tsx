import { useNavigate } from 'react-router-dom'
import { MiniPlayer } from '../components'
import { pick, useLang } from '../i18n'
import { usePlayer } from './PlayerProvider'

/** True when a started lecture keeps playing outside its own page → the mini player docks (V-13). */
export function useMiniVisible() {
  const p = usePlayer()
  return !!(p.lecture && p.started && p.source && p.source.kind !== 'youtube' && !p.hosted)
}

export function MiniPlayerHost() {
  const { t, lang } = useLang()
  const navigate = useNavigate()
  const p = usePlayer()
  const visible = useMiniVisible()
  if (!visible || !p.lecture) return null
  const l = p.lecture
  const d = p.duration || l.duration_seconds || 0
  return (
    <MiniPlayer
      title={pick(l.title_ar, l.title_translations, lang).text}
      sheikh={l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang).text : ''}
      thumb={l.poster_url ?? undefined}
      playing={p.playing}
      progress={d ? p.current / d : 0}
      onToggle={p.toggle}
      onClose={p.close}
      onExpand={() => navigate(`/lecture/${l.id}`)}
      example={l.is_example}
      audioLabel={p.source?.kind === 'audio' ? t('player.audioOnly') : undefined}
    />
  )
}
