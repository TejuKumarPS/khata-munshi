import { EyeIcon, EyeSlashIcon } from '@phosphor-icons/react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Frame } from './Frame'
import { AccountError, ACCOUNTS_ON, confirmEmail, DEMO, forgotPassword, ENDED, gate, resendCode, resetPassword, signIn, signUp, wasEnded } from './session'

type Step = 'login' | 'signup' | 'code' | 'forgot' | 'reset'

const TEXT: Record<Step, { title: string; go: string; busy: string }> = {
  login: { title: 'Log in', go: 'Log in', busy: 'Logging in…' },
  signup: { title: 'Create your account', go: 'Create account', busy: 'Creating account…' },
  code: { title: 'Check your email', go: 'Confirm', busy: 'Checking…' },
  forgot: { title: 'Forgot your password?', go: 'Email me a code', busy: 'Sending…' },
  reset: { title: 'Choose a new password', go: 'Save password', busy: 'Saving…' },
}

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
      {fresh && <small id="password-hint">8 or more characters, with a capital letter, a small letter, a number and a symbol.</small>}
    </div>
  )
}

const Code = () => (
  <Field id="code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} title="The 6 digits from the email" />
)

export function Login() {
  const go = useNavigate()
  const [step, setStep] = useState<Step>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [shop, setShop] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const [note, setNote] = useState(() => (wasEnded() ? ENDED : ''))

  useEffect(() => {
    document.title = `${TEXT[step].title} | Khata Munshi`
  }, [step])
  useEffect(() => {
    // Someone already signed in has no use for this page.
    if (gate() !== '/login') void go(gate() ?? '/app/speak', { replace: true })
  }, [go])

  const to = (next: Step, message = '') => {
    setStep(next)
    setWrong('')
    setNote(message)
  }
  const enter = async () => {
    const hasShop = await signIn(email, password)
    void go(hasShop ? '/app/speak' : '/setup', { replace: true, state: { shop } })
  }
  const run = async (data: FormData) => {
    const get = (k: string) => String(data.get(k) ?? '').trim()
    if (step === 'login') await enter()
    else if (step === 'signup') {
      await signUp(get('name'), email, password)
      to('code')
    } else if (step === 'code') {
      await confirmEmail(email, get('code'))
      await enter()
    } else if (step === 'forgot') {
      await forgotPassword(email)
      setPassword('')
      to('reset', 'We sent a code to your email.')
    } else {
      await resetPassword(email, get('code'), password)
      await enter()
    }
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setWrong('')
    try {
      await run(data)
    } catch (cause) {
      const known = cause instanceof AccountError
      if (known && cause.code === 'UserNotConfirmedException') to('code', cause.message)
      else setWrong(known ? cause.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const user = (
    <Field id="user" label="User ID" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
  )
  const mail = <Field id="email" label="Email" type="email" autoComplete="email" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
  const pass = (fresh: boolean) => <Password fresh={fresh} value={password} onChange={setPassword} />
  const fields: Record<Step, ReactNode> = {
    login: (
      <>
        {ACCOUNTS_ON ? mail : user}
        {pass(false)}
      </>
    ),
    signup: (
      <>
        <Field id="name" label="Your name" autoComplete="name" maxLength={60} />
        <Field id="shop" label="Shop name" autoComplete="organization" maxLength={60} value={shop} onChange={(e) => setShop(e.target.value)} />
        {mail}
        {pass(true)}
      </>
    ),
    code: <Code />,
    forgot: mail,
    reset: (
      <>
        <Code />
        {pass(true)}
      </>
    ),
  }
  const t = TEXT[step]
  return (
    <Frame title={t.title} text={note || (step === 'code' ? `We sent a 6-digit code to ${email}.` : undefined)}>
      <form key={step} className="stack" onSubmit={(e) => void submit(e)}>
        {fields[step]}
        <p className="wrong" role="alert">
          {wrong}
        </p>
        <button type="submit" className="btn btn-main wide" disabled={busy}>
          {busy ? t.busy : t.go}
        </button>
      </form>
      {!ACCOUNTS_ON && (
        <p className="demo-note">
          Demo login: ID <strong>{DEMO.id}</strong>, password <strong>{DEMO.password}</strong>
        </p>
      )}
      <div className="door-links">
        {ACCOUNTS_ON && step === 'login' && (
          <>
            <button type="button" onClick={() => to('forgot')}>Forgot password</button>
            <button type="button" onClick={() => to('signup')}>Create an account</button>
          </>
        )}
        {step === 'code' && (
          <button
            type="button"
            onClick={() =>
              void resendCode(email).then(
                () => setNote('We sent a new code.'),
                () => setWrong('The code could not be sent. Try again.'),
              )
            }
          >
            Send a new code
          </button>
        )}
        {step !== 'login' && (
          <button type="button" onClick={() => to('login')}>Back to log in</button>
        )}
      </div>
    </Frame>
  )
}
