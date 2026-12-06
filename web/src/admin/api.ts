import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

/** Admin API client (server/app/admin_api.py). Session = HttpOnly cookie; writes carry the CSRF token from login/me. */
export type Cap = 'overview' | 'content_view' | 'content_edit' | 'publish' | 'languages' | 'maajem_view' | 'maajem_edit' | 'health_view' | 'health_edit' | 'staff' | 'analytics_view' | 'analytics_edit'
export type Role = 'editor' | 'translation_reviewer' | 'maajem_supervisor' | 'presidency_viewer' | 'admin'
export type Me = { user: { id: number; email: string; name: string; role: Role; can: Cap[] }; csrf: string; demo: boolean }

export class AdminError extends Error {
  constructor(public status: number, public detail: { code?: string; [k: string]: unknown } | null, public retryAfter?: number) {
    super(`admin API ${status}`)
  }
}

let csrf = ''
let onUnauthenticated = () => {}

export async function call<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  if (method !== 'GET') headers['X-CSRF-Token'] = csrf
  const r = await fetch(path, { method, credentials: 'same-origin', headers, body: form ? body : body === undefined ? undefined : JSON.stringify(body) })
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    if (r.status === 401 && !path.endsWith('/auth/login') && !path.endsWith('/auth/totp/verify')) onUnauthenticated()
    throw new AdminError(r.status, data?.detail ?? null, Number(r.headers.get('Retry-After')) || undefined)
  }
  return data as T
}

/** GET with loading / error / reload. `error.status === 403` → the page shows A-12 «غير مصرّح». */
export function useQ<T>(path: string | null) {
  const [s, set] = useState<{ data?: T; error?: AdminError; loading: boolean }>({ loading: !!path })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    set((x) => ({ data: x.data, loading: true }))
    call<T>('GET', path).then(
      (data) => live && set({ data, loading: false }),
      (error) => live && set({ error: error instanceof AdminError ? error : new AdminError(0, null), loading: false }),
    )
    return () => { live = false }
  }, [path, n])
  const reload = useCallback(() => setN((x) => x + 1), [])
  return { ...s, reload, setData: (data: T) => set({ data, loading: false }) }
}

type AuthState = { me: Me | null; loading: boolean; refresh: () => Promise<void>; signIn: (me: Me) => void; signOut: () => Promise<void> }
const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const signIn = useCallback((m: Me) => { csrf = m.csrf; setMe(m) }, [])
  const refresh = useCallback(async () => {
    try { signIn(await call<Me>('GET', '/api/admin/auth/me')) } catch { setMe(null) } finally { setLoading(false) }
  }, [signIn])
  const signOut = useCallback(async () => {
    try { await call('POST', '/api/admin/auth/logout') } finally { csrf = ''; setMe(null) }
  }, [])
  useEffect(() => { onUnauthenticated = () => { csrf = ''; setMe(null) } }, [])
  useEffect(() => { void refresh() }, [refresh])
  return createElement(Ctx.Provider, { value: { me, loading, refresh, signIn, signOut } }, children)
}

export function useAuth() {
  const a = useContext(Ctx)
  if (!a) throw new Error('useAuth outside AuthProvider')
  return { ...a, can: (c: Cap) => !!a.me?.user.can.includes(c) }
}
