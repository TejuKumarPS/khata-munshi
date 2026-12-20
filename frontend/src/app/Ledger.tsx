import { MagnifyingGlassIcon, UserPlusIcon, XIcon } from '@phosphor-icons/react'
import { useDeferredValue, useMemo, useRef, useState, type FormEvent } from 'react'
import { NavLink, useNavigate, useSearchParams } from 'react-router'
import { useAccount } from '../account/session'
import { api } from '../api'
import { ago, days } from '../lib/format'
import { normalizePhone } from '../lib/phone'
import { problems } from '../lib/problems'
import { errorKind, useShop } from '../lib/shop'
import { already } from '../lib/sentences'
import type { LedgerCustomer } from '../lib/types'
import { Avatar, Money, Problem, RowBones } from '../ui/parts'
import { PhoneField } from '../ui/PhoneField'
import { Sheet } from '../ui/Sheet'
import { Snow } from '../ui/Snow'
import { useShell } from './ShellContext'

function Row({ c }: { c: LedgerCustomer }) {
  return (
    <li>
      <NavLink className="row" to={`/app/ledger/${c.customer_id}`}>
        <Avatar name={c.name} about={c.description} />
        <span className="row-name">
          <strong>{c.name}</strong>
          <small>{c.description}</small>
          {c.overdue ? (
            <small className="overdue">
              <i aria-hidden="true" /> Overdue · {days(c.days_since_last_entry)}
            </small>
          ) : (
            <small>{c.last_entry_ts ? `Last entry ${ago(c.days_since_last_entry)}` : 'No entries yet'}</small>
          )}
        </span>
        {c.balance === 0 ? (
          <span className="settled">Settled</span>
        ) : (
          <span className="row-money">
            <Money value={c.balance} className={c.balance > 0 ? 'due' : 'got'} />
            <small>{c.balance > 0 ? 'Will give' : 'Credit'}</small>
          </span>
        )}
      </NavLink>
    </li>
  )
}

function AddCustomer({ onClose }: { onClose: () => void }) {
  const { ledger } = useShop()
  const { toast } = useShell()
  const go = useNavigate()
  const [state, setState] = useState<{ busy: boolean; wrong?: string; badPhone?: boolean }>({ busy: false })
  const [tel, setTel] = useState('')
  const name = useRef<HTMLInputElement>(null)

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const who = String(data.get('customer') ?? '').trim()
    if (!who) {
      setState({ busy: false, wrong: 'Enter the customer’s name.' })
      name.current?.focus()
      return
    }
    const phone = normalizePhone(tel)
    if (tel.trim() && !phone) {
      setState({ busy: false, badPhone: true })
      return
    }
    setState({ busy: true })
    try {
      const made = await api.createCustomer({ name: who, name_hi: who, description: String(data.get('about') ?? '').trim(), ...(phone ? { phone } : {}) })
      await ledger.reload()
      onClose()
      if (made.existing) toast({ text: already(made.name), detail: 'This number was saved for them before.' })
      void go(`/app/ledger/${made.customer_id}`)
    } catch (cause) {
      setState({ busy: false, wrong: problems[errorKind(cause)] })
    }
  }
  return (
    <form className="stack" noValidate onSubmit={(e) => void add(e)}>
      <div className="field">
        <label htmlFor="c-name">Name</label>
        <input ref={name} id="c-name" name="customer" autoComplete="off" spellCheck={false} maxLength={40} aria-describedby="c-wrong" />
      </div>
      <div className="field">
        <label htmlFor="c-about">How you know them (optional)</label>
        <input id="c-about" name="about" autoComplete="off" maxLength={60} placeholder="Tailor, 2nd floor…" />
        <p id="c-wrong" className="wrong" role="alert">
          {state.wrong}
        </p>
      </div>
      <PhoneField
        id="c-phone" optional value={tel} wrong={state.badPhone ? 'Enter a 10-digit mobile number.' : undefined}
        onChange={(value) => {
          setTel(value)
          setState({ busy: false })
        }}
        onName={(picked) => {
          if (name.current && !name.current.value.trim()) name.current.value = picked
        }}
      />
      <button type="submit" className="btn btn-main wide" disabled={state.busy}>
        {state.busy ? 'Adding…' : 'Add customer'}
      </button>
    </form>
  )
}

/** The field only appears when Search is tapped, so focus follows the tap. */
const searchBox = (el: HTMLInputElement | null) => el?.focus()

export function Ledger() {
  const { ledger } = useShop()
  const { shopName } = useAccount()
  const [params, setParams] = useSearchParams()
  // The text lives here and the URL follows it. Reading it back from the URL loses fast typing.
  const [q, setText] = useState(() => params.get('q'))
  const query = useDeferredValue((q ?? '').trim().toLowerCase())
  const [adding, setAdding] = useState(false)
  const { data } = ledger
  const setQ = (next: string | null) => {
    setText(next)
    setParams(next === null ? {} : { q: next }, { replace: true })
  }

  const { get, give, groups } = useMemo(() => {
    const all = data?.customers ?? []
    const sum = (sign: 1 | -1) => all.reduce((s, c) => s + Math.max(0, sign * c.balance), 0)
    const shown = all
      .filter((c) => `${c.name} ${c.description}`.toLowerCase().includes(query))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
    return {
      get: sum(1),
      give: sum(-1),
      groups: [
        { title: 'Overdue', people: shown.filter((c) => c.overdue) },
        { title: 'Everyone else', people: shown.filter((c) => !c.overdue) },
      ].filter((g) => g.people.length),
    }
  }, [data, query])

  return (
    <>
      <header className="bar on-red">
        <Snow faint />
        {q === null ? (
          <div className="bar-row">
            <h1>{shopName}</h1>
            <button type="button" className="icon-btn" aria-label="Search customers" onClick={() => setQ('')}>
              <MagnifyingGlassIcon size={22} />
            </button>
          </div>
        ) : (
          <div className="bar-row search" role="search">
            <h1 className="sr-only">{shopName}</h1>
            <MagnifyingGlassIcon size={20} aria-hidden="true" />
            <input
              type="search" name="q" aria-label="Search customers" autoComplete="off" spellCheck={false}
              placeholder="Name or description…" value={q} onChange={(e) => setQ(e.target.value)}
              ref={searchBox}
            />
            <button type="button" className="icon-btn" aria-label="Close search" onClick={() => setQ(null)}>
              <XIcon size={20} />
            </button>
          </div>
        )}
        <dl className="totals">
          <div>
            <dt>You’ll get</dt>
            <dd className="got">{data ? <Money value={get} /> : <span className="bone" style={{ width: 80, height: 20 }} />}</dd>
          </div>
          <div>
            <dt>You’ll give</dt>
            <dd className="due">{data ? <Money value={give} /> : <span className="bone" style={{ width: 56, height: 20 }} />}</dd>
          </div>
        </dl>
      </header>

      <div className="paper khata">
        {!data && ledger.error && <Problem onRetry={() => void ledger.reload()}>{problems[ledger.error]}</Problem>}
        {!data && !ledger.error && <RowBones rows={7} />}
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h2 className="group">{g.title}</h2>
            <ul className="rows">
              {g.people.map((c) => (
                <Row key={c.customer_id} c={c} />
              ))}
            </ul>
          </section>
        ))}
        {data && !groups.length && (
          <div className="blank">
            <p>{query ? `No customer matches “${q?.trim()}”.` : 'No customers yet. Add your first one.'}</p>
          </div>
        )}
      </div>

      <div className="fab-dock">
        <button type="button" className="btn btn-main fab" onClick={() => setAdding(true)}>
          <UserPlusIcon size={20} /> Add customer
        </button>
      </div>
      <Sheet open={adding} title="Add customer" onClose={() => setAdding(false)}>
        <AddCustomer onClose={() => setAdding(false)} />
      </Sheet>
    </>
  )
}
