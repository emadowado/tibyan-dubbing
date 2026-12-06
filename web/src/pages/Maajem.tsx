import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Clock, Pencil, SquarePen, Trash } from 'lucide-react'
import { BottomSheet, Button, ConfirmDialog, IconButton, MaajimMark, TextField } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { useLang } from '../i18n'
import { formatDateParts } from '../lib/format'
import { clearHistory, deleteConversation, listHistory, renameConversation, type HistoryItem } from '../lib/maajem'
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery'
import { Chat } from './maajem/Chat'

/** Device history (spec §5.7): title, date, scope; open, rename, delete; «مسح السجل» confirms. */
function History({ refresh, current, onOpen, onNew }: { refresh: number; current: string | null; onOpen: (id: string) => void; onNew: () => void }) {
  const { t, lang } = useLang()
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState(false)
  const [renaming, setRenaming] = useState<HistoryItem | null>(null)
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<HistoryItem | 'all' | null>(null)
  const load = useCallback(() => listHistory().then((x) => { setItems(x); setError(false) }, () => setError(true)), [])
  useEffect(() => { void load() }, [load, refresh])

  const confirmDelete = async () => {
    try {
      if (deleting === 'all') await clearHistory()
      else if (deleting) await deleteConversation(deleting.id)
      if (deleting === 'all' || (deleting && deleting.id === current)) onNew()
    } catch { setError(true) }
    setDeleting(null)
    void load()
  }
  const saveName = async () => {
    if (renaming && name.trim()) await renameConversation(renaming.id, name.trim()).catch(() => setError(true))
    setRenaming(null)
    void load()
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 p-3">
        <Button variant="secondary" leadingIcon={SquarePen} block onClick={onNew}>{t('maajem.newChat')}</Button>
        <p className="text-caption text-text-tertiary">{t('maajem.historyNote')}</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1">
        {error && <p className="px-3 text-body-sm text-error">{t('maajem.historyError')}</p>}
        {items && !items.length && <p className="px-3 text-body-sm text-text-secondary">{t('maajem.historyEmpty')}</p>}
        <ul>
          {items?.map((x) => (
            <li key={x.id} className={`flex items-center rounded-md ${x.id === current ? 'bg-surface-tint' : ''}`}>
              <button type="button" onClick={() => onOpen(x.id)} aria-current={x.id === current || undefined} className="t-layer min-h-touch min-w-0 flex-1 rounded-md px-3 py-2 text-start">
                <span className="block truncate text-body-sm font-medium">{x.title}</span>
                <span className="block truncate text-caption text-text-tertiary">
                  {formatDateParts(new Date(x.created_at), lang, false).hijri} · {x.scope.lecture_title ? <bdi lang="ar">{x.scope.lecture_title}</bdi> : t('maajem.scopeAll')}
                </span>
              </button>
              <IconButton icon={Pencil} iconSize={18} label={t('maajem.rename')} onClick={() => { setRenaming(x); setName(x.title ?? '') }} />
              <IconButton icon={Trash} iconSize={18} label={t('maajem.delete')} onClick={() => setDeleting(x)} />
            </li>
          ))}
        </ul>
      </div>
      {!!items?.length && <div className="shrink-0 p-3"><Button variant="ghost" block onClick={() => setDeleting('all')}>{t('maajem.clear')}</Button></div>}

      <BottomSheet open={!!renaming} onClose={() => setRenaming(null)} title={t('maajem.rename')} closeLabel={t('shell.close')}
        footer={<Button onClick={() => void saveName()}>{t('maajem.save')}</Button>}>
        <TextField label={t('maajem.renameLabel')} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </BottomSheet>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => void confirmDelete()} danger
        title={t(deleting === 'all' ? 'maajem.clearConfirm' : 'maajem.deleteConfirm')} body={deleting === 'all' ? t('maajem.clearBody') : undefined}
        confirmLabel={t(deleting === 'all' ? 'maajem.clear' : 'maajem.delete')} cancelLabel={t('common.cancel')} />
    </div>
  )
}

/** V-10 «معاجم»: mobile full page (header: back · title · history · new chat); desktop 280px history + chat ≤ 800px. */
export default function Maajem() {
  const { t } = useLang()
  usePageTitle(t('maajem.name'))
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const desktop = useMediaQuery(DESKTOP)
  const lectureParam = Number(params.get('lecture')) || null
  const [chatKey, setChatKey] = useState(0)
  const [opened, setOpened] = useState<string | null>(params.get('c'))
  const [current, setCurrent] = useState<string | null>(params.get('c'))
  const [refresh, setRefresh] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)

  const open = (id: string) => { setOpened(id); setCurrent(id); setChatKey((k) => k + 1); setHistoryOpen(false); setParams({ c: id }, { replace: true }) }
  const fresh = () => {
    setOpened(null); setCurrent(null); setChatKey((k) => k + 1); setHistoryOpen(false)
    setParams(lectureParam ? { lecture: String(lectureParam) } : {}, { replace: true })
  }
  const history = <History refresh={refresh} current={current} onOpen={open} onNew={fresh} />

  return (
    <div className="mx-auto flex overflow-hidden h-[calc(100dvh-var(--topbar-h)-var(--tabbar-h)-env(safe-area-inset-bottom))] max-w-content xl:h-[calc(100dvh-var(--topbar-h))] xl:px-gutter">
      {desktop && <aside aria-label={t('maajem.historyTitle')} className="w-[280px] shrink-0 border-e border-border-subtle">{history}</aside>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-1 px-2 py-1 xl:px-4">
          {lectureParam && !desktop && <IconButton icon={ArrowRight} mirror label={t('maajem.back')} onClick={() => navigate(-1)} />}
          <h1 className="flex flex-1 items-center gap-2 px-2 text-h3"><MaajimMark size={24} className="text-link" aria-hidden="true" />{t('maajem.name')}</h1>
          {!desktop && <IconButton icon={Clock} label={t('maajem.history')} onClick={() => setHistoryOpen(true)} />}
          {!desktop && <IconButton icon={SquarePen} label={t('maajem.newChat')} onClick={fresh} />}
        </header>
        <div className="min-h-0 flex-1">
          <Chat
            key={chatKey}
            lectureId={opened ? null : lectureParam}
            conversationId={opened}
            onConversation={(id) => { if (id !== current) { setCurrent(id); setParams({ c: id }, { replace: true }) } }}
            onScope={(id) => setParams(id ? { lecture: String(id) } : {}, { replace: true })}
            onDone={() => setRefresh((n) => n + 1)}
          />
        </div>
      </div>
      {!desktop && (
        <BottomSheet open={historyOpen} onClose={() => setHistoryOpen(false)} title={t('maajem.historyTitle')} closeLabel={t('shell.close')}>
          <div className="-mx-6 -my-4 h-[60vh]">{history}</div>
        </BottomSheet>
      )}
    </div>
  )
}
