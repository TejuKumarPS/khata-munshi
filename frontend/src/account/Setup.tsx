import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { Frame } from './Frame'
import { AccountError, createShop, gate } from './session'

const CHOICES = [
  { value: 'sample', title: 'Load sample customers', text: '12 made-up customers, so you can try everything.' },
  { value: 'empty', title: 'Start empty', text: 'Add your own customers as you go.' },
]

/** The first login: name the shop, then choose how it starts. */
export function Setup() {
  const go = useNavigate()
  const { state } = useLocation() as { state: { shop?: string } | null }
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const to = gate()
  if (to !== '/setup' && !busy) return <Navigate to={to ?? '/app/speak'} replace />

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setWrong('')
    try {
      await createShop(String(data.get('shop')).trim(), data.get('start') === 'sample')
      void go('/app/speak', { replace: true })
    } catch (cause) {
      setWrong(cause instanceof AccountError ? cause.message : 'Something went wrong. Try again.')
      setBusy(false)
    }
  }
  return (
    <Frame title="Set up your shop">
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="field">
          <label htmlFor="shop">Shop name</label>
          <input id="shop" name="shop" required pattern=".*\S.*" maxLength={60} autoComplete="organization" defaultValue={state?.shop} />
        </div>
        <fieldset className="choices">
          <legend>How do you want to start?</legend>
          {CHOICES.map((c, i) => (
            <label key={c.value}>
              <input type="radio" name="start" value={c.value} defaultChecked={i === 0} />
              <span>
                <strong>{c.title}</strong>
                {c.text}
              </span>
            </label>
          ))}
        </fieldset>
        <p className="wrong" role="alert">
          {wrong}
        </p>
        <button type="submit" className="btn btn-main wide" disabled={busy}>
          {busy ? 'Opening your shop…' : 'Open my shop'}
        </button>
      </form>
    </Frame>
  )
}
