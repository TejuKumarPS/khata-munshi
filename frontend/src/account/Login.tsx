import { CheckIcon, EyeIcon, EyeSlashIcon, StorefrontIcon } from '@phosphor-icons/react'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ease, LEAVE_MS, pause, spring } from '../lib/motion'
import { Frame } from './Frame'
import type { Visitor } from './Scene'
import { AccountError, ACCOUNTS_ON, confirmEmail, DEMO, DEMO_ON, forgotPassword, ENDED, gate, resendCode, resetPassword, signIn, signUp, wasEnded } from './session'

type Step = 'login' | 'signup' | 'code' | 'forgot' | 'reset'

const TEXT: Record<Step, { title: string; go: string; busy: string; visitor: Visitor }> = {
  login: { title: 'Welcome back', go: 'Log in', busy: 'Logging in…', visitor: { who: 'ramesh', says: 'I came to pay my udhaar!' } },
  signup: { title: 'Open your khata', go: 'Create account', busy: 'Creating account…', visitor: { who: 'meena', says: 'What is your shop called?' } },
  code: { title: 'Check your email', go: 'Confirm', busy: 'Checking…', visitor: { who: 'pinky', says: 'The code is in your email.' } },
  forgot: { title: 'Forgot your password?', go: 'Email me a code', busy: 'Sending…', visitor: { who: 'dadaji', says: 'I forget things too.' } },
  reset: { title: 'Choose a new password', go: 'Save password', busy: 'Saving…', visitor: { who: 'meena', says: 'Pick one nobody can guess.' } },
}
const TABS = [
  { step: 'login', label: 'Log in' },
  { step: 'signup', label: 'Register' },
] as const
const RESEND_S = 30
const NO_ACCOUNTS = 'This version runs on sample data, so accounts are off. You can try the whole app in the demo shop.'

/** The usual password rules of a Cognito user pool. Cognito has the last word. */
const RULES: { label: string; met: (p: string) => boolean }[] = [
  { label: '8 characters', met: (p) => p.length >= 8 },
  { label: 'Capital letter', met: (p) => /[A-Z]/.test(p) },
  { label: 'Small letter', met: (p) => /[a-z]/.test(p) },
  { label: 'Number', met: (p) => /\d/.test(p) },
  { label: 'Symbol, like @ or #', met: (p) => /[^A-Za-z0-9\s]/.test(p) },
]

function Field({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & React.ComponentProps<'input'>) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={id} required aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <small id={`${id}-hint`}>{hint}</small>
      )}
    </div>
  )
}

function Password({ fresh, value, onChange }: { fresh: boolean; value: string; onChange: (v: string) => void }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="field">
      <label htmlFor="password">{fresh ? 'New password' : 'Password'}</label>
      <div className="peek">
        <input
          id="password" name="password" type={shown ? 'text' : 'password'} required minLength={fresh ? 8 : undefined}
          aria-describedby={fresh ? 'password-hint' : undefined}
          autoComplete={fresh ? 'new-password' : 'current-password'} value={value} onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="icon-btn" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
          {shown ? <EyeSlashIcon size={20} /> : <EyeIcon size={20} />}
        </button>
      </div>
      {fresh && (
        <ul id="password-hint" className="rules">
          {RULES.map(({ label, met }) => {
            const done = met(value)
            return (
              <li key={label} className={done ? 'done' : undefined}>
                <span>
                  {done && (
                    <motion.i initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring}>
                      <CheckIcon size={11} weight="bold" />
                    </motion.i>
                  )}
                </span>
                {label}
                {done && <em className="sr-only"> done</em>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Sends itself when `send` is set and all six digits are in. */
const Code = ({ send = false }: { send?: boolean }) => (
  <Field
    id="code" label="6-digit code" className="digits" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
    title="The 6 digits from the email"
    onChange={(e) => {
      e.target.value = e.target.value.replace(/\D/g, '')
      if (send && e.target.value.length === 6) e.target.form?.requestSubmit()
    }}
  />
)

export function Login() {
  const go = useNavigate()
  const { pathname } = useLocation()
  const still = useReducedMotion()
  const [step, setStep] = useState<Step>(pathname === '/register' ? 'signup' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [shop, setShop] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const [note, setNote] = useState(() => (wasEnded() ? ENDED : ''))
  const [fails, setFails] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [wait, setWait] = useState(0)
  const working = useRef(false)

  useEffect(() => {
    document.title = `${TEXT[step].title} | Khata Munshi`
  }, [step])
  useEffect(() => {
    // Someone already signed in has no use for this page.
    if (gate() !== '/login') void go(gate() ?? '/app/speak', { replace: true })
  }, [go])

  useEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const to = (next: Step, message = '') => {
    setStep(next)
    setWrong('')
    setNote(message)
  }
  const open = async (id: string, secret: string) => {
    const hasShop = await signIn(id, secret)
    setLeaving(true)
    if (!still) await pause(LEAVE_MS)
    void go(hasShop ? '/app/speak' : '/setup', { replace: true, state: { shop } })
  }
  const enter = () => open(email, password)
  const run = async (data: FormData) => {
    const get = (k: string) => String(data.get(k) ?? '').trim()
    if (step === 'login') await enter()
    else if (step === 'signup') {
      if (await signUp(get('name'), email, password)) await enter()
      else {
        setWait(RESEND_S)
        to('code')
      }
    } else if (step === 'code') {
      await confirmEmail(email, get('code'))
      await enter()
    } else if (step === 'forgot') {
      await forgotPassword(email)
      setPassword('')
      to('reset', `If ${email} has an active account, a code is on its way.`)
    } else {
      await resetPassword(email, get('code'), password)
      await enter()
    }
  }
  const attempt = async (work: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setBusy(true)
    setWrong('')
    try {
      await work()
    } catch (cause) {
      const known = cause instanceof AccountError
      if (known && cause.code === 'UserNotConfirmedException') to('code', cause.message)
      else {
        setWrong(known ? cause.message : 'Something went wrong. Try again.')
        setFails((n) => n + 1)
      }
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    void attempt(() => run(data))
  }
  const demo = () => void attempt(() => open(DEMO.id, DEMO.password))
  const resend = () => {
    setWait(RESEND_S)
    setWrong('')
    void resendCode(email).then(
      () => setNote(`We sent a new code to ${email}.`),
      (cause: unknown) => setWrong(cause instanceof AccountError ? cause.message : 'The code could not be sent. Try again.'),
    )
  }

  const user = (
    <Field id="user" label="User ID" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
  )
  const mail = <Field id="email" label="Email" type="email" autoComplete="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
  // The demo ID also goes in this box, and it is not an email address.
  const mailOrDemo = (
    <Field id="email" label="Email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
  )
  const pass = (fresh: boolean) => <Password fresh={fresh} value={password} onChange={setPassword} />
  const fields: Record<Step, ReactNode> = {
    login: (
      <>
        {!ACCOUNTS_ON ? user : DEMO_ON ? mailOrDemo : mail}
        {pass(false)}
      </>
    ),
    signup: (
      <>
        <Field id="shop" label="Shop name" autoComplete="organization" pattern=".*\S.*" maxLength={60} value={shop} onChange={(e) => setShop(e.target.value)} />
        <Field id="name" label="Your name" autoComplete="name" pattern=".*\S.*" maxLength={60} />
        {mail}
        {pass(true)}
      </>
    ),
    code: <Code send />,
    forgot: mail,
    reset: (
      <>
        <Code />
        {pass(true)}
      </>
    ),
  }
  const t = TEXT[step]
  const choosing = step === 'login' || step === 'signup'
  const noAccounts = step === 'signup' && !ACCOUNTS_ON
  const named = step === 'signup' && shop.trim().length > 2
  const HELP: Partial<Record<Step, string>> = {
    code: `We sent a 6-digit code to ${email}.`,
    forgot: 'Enter your email and we will send you a code.',
  }
  return (
    <Frame
      title={t.title} text={noAccounts ? NO_ACCOUNTS : note || HELP[step]} fails={fails} leaving={leaving}
      visitor={named ? { who: 'meena', says: 'Looks good on the board!' } : t.visitor}
      sign={step === 'signup' || step === 'code' ? shop : ''}
      top={choosing && (
        <div className="door-tabs">
          {TABS.map((tab) => (
            <button key={tab.step} type="button" aria-pressed={step === tab.step} onClick={() => to(tab.step)}>
              {step === tab.step && <motion.span layoutId="door-tab" transition={spring} />}
              <b>{tab.label}</b>
            </button>
          ))}
        </div>
      )}
    >
      {!noAccounts && (
        <motion.form
          key={step} className="stack" onSubmit={submit}
          initial={{ opacity: 0, x: step === 'login' ? -28 : 28 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease }}
        >
          {fields[step]}
          <p className="wrong" role="alert">
            {wrong}
          </p>
          <button type="submit" className="btn btn-main wide" disabled={busy}>
            {busy ? t.busy : t.go}
          </button>
        </motion.form>
      )}
      <div className="door-links">
        {ACCOUNTS_ON && step === 'login' && (
          <button type="button" onClick={() => to('forgot')}>Forgot password?</button>
        )}
        {step === 'code' && (
          <button type="button" disabled={wait > 0} onClick={resend}>
            {wait > 0 ? `New code in ${wait}s` : 'Send a new code'}
          </button>
        )}
        {!choosing && (
          <button type="button" onClick={() => to('login')}>Back to log in</button>
        )}
      </div>
      {DEMO_ON && choosing && (
        <button type="button" className="btn btn-soft wide" disabled={busy} onClick={demo}>
          <StorefrontIcon size={20} /> Try the demo shop
        </button>
      )}
    </Frame>
  )
}
