import { useSyncExternalStore } from 'react'
import { SHOP } from '../lib/format'

/**
 * Login with an Amazon Cognito user pool, over its public HTTPS API.
 * Accounts work as soon as VITE_USER_POOL_CLIENT_ID is set, except on sample data.
 * Beside them there is one demo login, checked in the browser. It protects nothing: it only lets people try the app.
 * VITE_REQUIRE_LOGIN="true" takes the demo login away, for when the API accepts nothing but login tokens.
 * The app client needs ALLOW_USER_PASSWORD_AUTH and ALLOW_REFRESH_TOKEN_AUTH, and no secret.
 */
const CLIENT = import.meta.env.VITE_USER_POOL_CLIENT_ID ?? ''
// A pool ID starts with its region: ap-south-1_XXXXXXXXX.
const REGION = (import.meta.env.VITE_USER_POOL_ID ?? '').split('_')[0] || 'ap-south-1'
const API = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
const REQUIRED = import.meta.env.VITE_REQUIRE_LOGIN === 'true' && import.meta.env.VITE_USE_MOCK !== 'true'
export const ACCOUNTS_ON = REQUIRED || (CLIENT !== '' && import.meta.env.VITE_USE_MOCK !== 'true')
export const DEMO_ON = !REQUIRED
export const DEMO = { id: 'demo', password: 'demo123' } as const

interface Session {
  /** Empty for the demo login, which has no token. */
  idToken: string
  refreshToken: string
  /** Milliseconds since 1970. */
  expires: number
  email: string
  shopName: string | null
}
interface Tokens {
  AuthenticationResult?: { IdToken: string; RefreshToken?: string; ExpiresIn: number }
}

const KEY = ACCOUNTS_ON ? 'khata-session' : 'khata-demo'
const listeners = new Set<() => void>()

function restore(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null
    return saved && !saved.idToken && !DEMO_ON ? null : saved
  } catch {
    return null
  }
}
let session = restore()

/** True when the server or Cognito ended the session, not the shopkeeper. The login page says so. */
let ended = false
export const wasEnded = () => ended

function keep(next: Session | null) {
  session = next
  if (next) ended = false
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // Private browsing: signed in until the page closes.
  }
  listeners.forEach((l) => l())
}

/** An error whose message can be shown as it is. `code` is Cognito's name for it. */
export class AccountError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'AccountError'
    this.code = code
  }
}

const MESSAGES: Record<string, string> = {
  UsernameExistsException: 'There is already an account with this email. Log in instead.',
  NotAuthorizedException: 'That email and password do not match.',
  UserNotFoundException: 'That email and password do not match.',
  UserNotConfirmedException: 'Enter the code we emailed you to finish signing up.',
  CodeMismatchException: 'That code is not right. Check the email and try again.',
  ExpiredCodeException: 'That code has expired. Ask for a new one.',
  InvalidPasswordException: 'Choose a stronger password: 8 or more characters, with a capital letter, a small letter, a number and a symbol.',
  InvalidParameterException: 'Check the email address and password.',
  LimitExceededException: 'Too many tries. Wait a few minutes and try again.',
  TooManyRequestsException: 'Too many tries. Wait a few minutes and try again.',
}

async function post(url: string, headers: HeadersInit, body: unknown): Promise<Response> {
  try {
    return await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new AccountError('offline', 'Could not connect. Check your internet and try again.')
  }
}

async function cognito<T>(action: string, body: Record<string, unknown>): Promise<T> {
  if (!CLIENT) throw new AccountError('setup', 'Login is not set up on this site yet.')
  const res = await post(
    `https://cognito-idp.${REGION}.amazonaws.com/`,
    { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${action}` },
    { ClientId: CLIENT, ...body },
  )
  const data = (await res.json().catch(() => ({}))) as T & { __type?: string }
  if (!res.ok) {
    const code = data.__type?.split('#').pop() ?? 'server'
    throw new AccountError(code, MESSAGES[code] ?? 'Something went wrong. Try again.')
  }
  return data
}

/** Returns true when the account can log in at once, without a code from the email. */
export const signUp = async (name: string, email: string, password: string): Promise<boolean> =>
  (await cognito<{ UserConfirmed?: boolean }>('SignUp', {
    Username: email,
    Password: password,
    UserAttributes: [{ Name: 'email', Value: email }, { Name: 'name', Value: name }],
  })).UserConfirmed === true
export const confirmEmail = (email: string, code: string) =>
  cognito('ConfirmSignUp', { Username: email, ConfirmationCode: code })
export const resendCode = (email: string) => cognito('ResendConfirmationCode', { Username: email })
export const forgotPassword = (email: string) => cognito('ForgotPassword', { Username: email })
export const resetPassword = (email: string, code: string, password: string) =>
  cognito('ConfirmForgotPassword', { Username: email, ConfirmationCode: code, Password: password })

async function shopCall(path: string, init: RequestInit = {}): Promise<{ shop: { name?: string; shop_name?: string } | null }> {
  const token = await idToken()
  let res: Response
  try {
    res = await fetch(API + path, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new AccountError('offline', 'Could not connect. Check your internet and try again.')
  }
  if (res.status === 401) {
    endSession(token)
    throw new AccountError('signed_out', ENDED)
  }
  if (!res.ok) throw new AccountError('server', 'Your shop could not be loaded. Try again.')
  return (await res.json()) as { shop: { name?: string; shop_name?: string } | null }
}
const nameOf = (shop: { name?: string; shop_name?: string } | null) => shop?.shop_name ?? shop?.name ?? null

/** Signs in and looks up the shop. Returns false when this account has no shop yet. */
export async function signIn(email: string, password: string): Promise<boolean> {
  const id = email.trim().toLowerCase()
  if (DEMO_ON && (!ACCOUNTS_ON || id === DEMO.id)) {
    if (id !== DEMO.id || password !== DEMO.password) throw new AccountError('wrong', 'That ID and password do not match.')
    keep({ idToken: '', refreshToken: '', expires: 0, email: DEMO.id, shopName: SHOP })
    return true
  }
  const { AuthenticationResult: r } = await cognito<Tokens>('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    AuthParameters: { USERNAME: email, PASSWORD: password },
  })
  if (!r) throw new AccountError('challenge', 'This account needs another step that the app does not support yet.')
  keep({ idToken: r.IdToken, refreshToken: r.RefreshToken ?? '', expires: Date.now() + r.ExpiresIn * 1000, email, shopName: null })
  let shop
  try {
    shop = (await shopCall('/me')).shop
  } catch (cause) {
    // Staying signed in here would offer shop setup to someone who may already have a shop, and setup can replace it.
    keep(null)
    ended = false
    throw cause instanceof AccountError && cause.code === 'signed_out'
      ? new AccountError('server', 'Your shop could not be loaded. Try again.')
      : cause
  }
  if (session) keep({ ...session, shopName: nameOf(shop) })
  return shop !== null
}

export async function createShop(shopName: string, loadSample: boolean): Promise<void> {
  const { shop } = await shopCall('/shop', {
    method: 'POST',
    body: JSON.stringify({ shop_name: shopName, load_sample: loadSample }),
  })
  if (session) keep({ ...session, shopName: nameOf(shop) ?? shopName })
}

export const ENDED = 'Your session ended. Please log in again.'

/** Call this when the server refuses `token`. A late answer about an older token must not end a newer session. */
export function endSession(token: string) {
  if (!token || session?.idToken !== token) return
  ended = true
  keep(null)
}

/** The answers that mean the login itself is over. Anything else, such as being offline, may pass. */
const OVER = new Set(['signed_out', 'NotAuthorizedException', 'UserNotFoundException', 'UserNotConfirmedException', 'PasswordResetRequiredException'])

async function refresh(old: Session): Promise<string> {
  try {
    const { AuthenticationResult: r } = await cognito<Tokens>('InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      AuthParameters: { REFRESH_TOKEN: old.refreshToken },
    })
    if (!r) throw new AccountError('signed_out', ENDED)
    // Logged out while this was on its way: leave it that way.
    if (session?.idToken !== old.idToken) throw new AccountError('signed_out', ENDED)
    keep({ ...session, idToken: r.IdToken, expires: Date.now() + r.ExpiresIn * 1000 })
    return r.IdToken
  } catch (cause) {
    if (cause instanceof AccountError && OVER.has(cause.code)) {
      endSession(old.idToken)
      throw new AccountError('signed_out', ENDED)
    }
    throw cause
  }
}
let refreshing: Promise<string> | null = null

/** True for the demo login, which has no token to send. */
export const isDemo = () => session?.idToken === ''

/** A valid ID token, refreshed quietly when it is about to run out. Calls made together share one refresh. */
export async function idToken(): Promise<string> {
  if (!session) throw new AccountError('signed_out', ENDED)
  if (session.expires - Date.now() > 60_000) return session.idToken
  refreshing ??= refresh(session).finally(() => {
    refreshing = null
  })
  return refreshing
}

export function signOut() {
  ended = false
  keep(null)
}
/** Where someone opening the app should be sent first, if anywhere. */
export const gate = () => (!session ? '/login' : !session.shopName ? '/setup' : null)

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
export function useAccount() {
  const now = useSyncExternalStore(subscribe, () => session)
  return { email: now?.email ?? null, shopName: now?.shopName ?? SHOP }
}
