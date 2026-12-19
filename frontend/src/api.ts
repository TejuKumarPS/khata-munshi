/** All network calls. With VITE_USE_MOCK=true every call is answered by mock.ts instead. */
import { AccountError, ACCOUNTS_ON, endSession, idToken, isDemo } from './account/session'
import { readChoice, readSentence } from './lib/read'
import type { Backend, ChooseResponse, InterpretResponse } from './lib/types'

const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
const KEY = import.meta.env.VITE_DEMO_KEY ?? ''
export const IS_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

const TIMEOUT_MS = 20_000
const POLL_EVERY_MS = 1_500
const POLL_GIVE_UP_MS = 60_000

export type ApiErrorKind = 'offline' | 'timeout' | 'key' | 'input' | 'server' | 'transcribe' | 'phone'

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
  // The API answers "unclear" both for an unclear sentence and when its AI model fails,
  // so the app then tries its own rules. Nothing is saved before the shopkeeper says yes.
  async interpret(transcript) {
    const r = await call<InterpretResponse>('POST', '/voice/interpret', { transcript, mode: 'entry' })
    if (r.status !== 'unclear') return r
    try {
      const { customers } = await http.getLedger()
      const own = await readSentence(transcript, customers, async (id) => (await http.getEntries(id)).entries)
      return own.status === 'unclear' ? r : own
    } catch {
      return r
    }
  },
  async interpretChoice(transcript, candidates) {
    const r = await call<ChooseResponse>('POST', '/voice/interpret', { transcript, mode: 'choose', candidates })
    return r.status === 'unclear' ? readChoice(transcript, candidates) : r
  },
  interpretYesNo: (transcript) => call('POST', '/voice/interpret', { transcript, mode: 'yesno' }),
  speak: (text, name) => call('POST', '/speak', { text, lang: 'en-IN', ...(name ? { name } : {}) }),
  saveEntry: (body) => call('POST', '/entries', body),
  async createCustomer(body) {
    try {
      return await call('POST', '/customers', body)
    } catch (cause) {
      const owner = cause instanceof ApiError && cause.kind === 'input' && /already belongs to (.+)$/.exec(cause.message)?.[1]
      if (!owner) throw cause
      // The API says whose number it is, but not their id. Only use it when there is no doubt.
      const { customers } = await http.getLedger()
      const byPhone = customers.filter((c) => c.phone && c.phone === body.phone)
      const [only, ...more] = byPhone.length ? byPhone : customers.filter((c) => c.name === owner)
      if (!only || more.length) throw new ApiError('phone', cause.message)
      return { customer_id: only.customer_id, name: only.name, existing: true }
    }
  },
  setPhone: (customer_id, phone) => call('POST', '/customers/phone', { customer_id, phone }),
  getLedger: () => call('GET', '/ledger'),
  getEntries: (id) => call('GET', `/entries?customer_id=${encodeURIComponent(id)}`),
  getReminders: () => call('GET', '/reminders'),
  refreshReminders: () => call('POST', '/reminders/refresh'),
  getSummary: () => call('GET', '/summary'),
  refreshSummary: () => call('POST', '/summary/refresh'),
  resetDemo: () => call('POST', '/demo/reset', { load_sample: true }),
}

export const api: Backend = IS_MOCK ? (await import('./mock')).createMockBackend() : http
