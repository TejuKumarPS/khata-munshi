/** All network calls. With VITE_USE_MOCK=true every call is answered by mock.ts instead. */
import { AccountError, ACCOUNTS_ON, endSession, idToken, isDemo } from './account/session'
import type { Backend } from './lib/types'

const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
const KEY = import.meta.env.VITE_DEMO_KEY ?? ''
export const IS_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

const TIMEOUT_MS = 20_000
const POLL_EVERY_MS = 1_500
const POLL_GIVE_UP_MS = 60_000

export type ApiErrorKind = 'offline' | 'timeout' | 'key' | 'input' | 'server' | 'transcribe'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  constructor(kind: ApiErrorKind, message: string) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (cause) {
    const timedOut = cause instanceof DOMException && cause.name === 'TimeoutError'
    throw new ApiError(timedOut ? 'timeout' : 'offline', String(cause))
  }
}

/** The login token of a real account. Until every route accepts it, the demo key goes along too. */
async function token(): Promise<string | null> {
  if (!ACCOUNTS_ON || isDemo()) return null
  try {
    return await idToken()
  } catch (cause) {
    const code = cause instanceof AccountError ? cause.code : 'server'
    throw new ApiError(code === 'signed_out' ? 'key' : code === 'offline' ? 'offline' : 'server', String(cause))
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const isPost = method === 'POST'
  const login = await token()
  // The API's CORS rule allows these three headers only.
  const res = await request(BASE + path, {
    method,
    headers: {
      ...(login ? { authorization: `Bearer ${login}` } : {}),
      ...(KEY ? { 'x-demo-key': KEY } : {}),
      ...(isPost ? { 'content-type': 'application/json' } : {}),
    },
    ...(isPost ? { body: JSON.stringify(body ?? {}) } : {}),
  })
  if (res.status === 401 && login) endSession(login)
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok || data === null) {
    const message =
      typeof data === 'object' && data !== null && 'error' in data
        ? String(data.error)
        : `HTTP ${res.status}`
    const kind = res.status === 401 ? 'key' : res.status === 400 ? 'input' : 'server'
    throw new ApiError(kind, message)
  }
  return data as T
}

const http: Backend = {
  getUploadUrl: (ext) => call('POST', '/voice/upload-url', { ext }),
  async uploadAudio(url, blob) {
    // No extra headers: the signed S3 URL rejects anything it was not signed for.
    const res = await request(url, { method: 'PUT', body: blob })
    if (!res.ok) throw new ApiError('server', `upload failed ${res.status}`)
  },
  startTranscribe: (s3_key) => call('POST', '/voice/transcribe', { s3_key }),
  async pollTranscript(job) {
    const started = Date.now()
    while (Date.now() - started < POLL_GIVE_UP_MS) {
      const r = await call<{ status: string; transcript?: string }>(
        'GET',
        `/voice/transcribe?job=${encodeURIComponent(job)}`,
      )
      if (r.status === 'COMPLETED') return r.transcript ?? ''
      if (r.status === 'FAILED') throw new ApiError('transcribe', 'transcription failed')
      await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS))
    }
    throw new ApiError('timeout', 'transcription timed out')
  },
  interpret: (transcript) => call('POST', '/voice/interpret', { transcript, mode: 'entry' }),
  interpretChoice: (transcript, candidates) =>
    call('POST', '/voice/interpret', { transcript, mode: 'choose', candidates }),
  interpretYesNo: (transcript) => call('POST', '/voice/interpret', { transcript, mode: 'yesno' }),
  speak: (text) => call('POST', '/speak', { text, lang: 'hi-IN' }),
  saveEntry: (body) => call('POST', '/entries', body),
  createCustomer: (body) => call('POST', '/customers', body),
  getLedger: () => call('GET', '/ledger'),
  getEntries: (id) => call('GET', `/entries?customer_id=${encodeURIComponent(id)}`),
  getReminders: () => call('GET', '/reminders'),
  refreshReminders: () => call('POST', '/reminders/refresh'),
  getSummary: () => call('GET', '/summary'),
  refreshSummary: () => call('POST', '/summary/refresh'),
  resetDemo: () => call('POST', '/demo/reset', { load_sample: true }),
}

export const api: Backend = IS_MOCK ? (await import('./mock')).createMockBackend() : http
