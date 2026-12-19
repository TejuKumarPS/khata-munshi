import { useSyncExternalStore } from 'react'
import { SHOP } from '../lib/format'

/**
 * Login with an Amazon Cognito user pool, over its public HTTPS API.
 * It switches on when VITE_COGNITO_CLIENT_ID is set. Without it there is one demo login, checked in the
 * browser. That login protects nothing: it only lets people try the app.
 * The app client needs ALLOW_USER_PASSWORD_AUTH and ALLOW_REFRESH_TOKEN_AUTH, and no secret.
 */
const CLIENT = import.meta.env.VITE_COGNITO_CLIENT_ID ?? ''
const REGION = import.meta.env.VITE_COGNITO_REGION ?? 'ap-south-1'
const API = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
export const ACCOUNTS_ON = CLIENT !== ''
export const DEMO = { id: 'demo', password: 'demo123' } as const

interface Session {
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
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null
  } catch {
    return null
  }
}
let session = restore()

function keep(next: Session | null) {
  session = next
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
  InvalidPasswordException: 'Choose a stronger password: 8 or more characters, with a capital letter and a number.',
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

export const signUp = (name: string, email: string, password: string) =>
  cognito('SignUp', {
    Username: email,
    Password: password,
    UserAttributes: [{ Name: 'email', Value: email }, { Name: 'name', Value: name }],
  })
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
  if (!res.ok) throw new AccountError('server', 'Your shop could not be loaded. Try again.')
  return (await res.json()) as { shop: { name?: string; shop_name?: string } | null }
}
const nameOf = (shop: { name?: string; shop_name?: string } | null) => shop?.shop_name ?? shop?.name ?? null

/** Signs in and looks up the shop. Returns false when this account has no shop yet. */
export async function signIn(email: string, password: string): Promise<boolean> {
  if (!ACCOUNTS_ON) {
    const id = email.trim().toLowerCase()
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
  const { shop } = await shopCall('/me')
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

/** A valid ID token, refreshed quietly when it is about to run out. */
export async function idToken(): Promise<string> {
  if (!session) throw new AccountError('signed_out', 'Please log in again.')
  if (session.expires - Date.now() > 60_000) return session.idToken
  try {
    const { AuthenticationResult: r } = await cognito<Tokens>('InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      AuthParameters: { REFRESH_TOKEN: session.refreshToken },
    })
    if (!r) throw new AccountError('signed_out', 'Please log in again.')
    keep({ ...session, idToken: r.IdToken, expires: Date.now() + r.ExpiresIn * 1000 })
    return r.IdToken
  } catch (cause) {
    // Being offline is not a reason to log anyone out.
    if (!(cause instanceof AccountError && cause.code === 'offline')) keep(null)
    throw cause
  }
}

export const signOut = () => keep(null)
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
