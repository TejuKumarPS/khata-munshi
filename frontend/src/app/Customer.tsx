import { ArrowLeftIcon, ChartBarIcon, CheckIcon, CopyIcon, PaperPlaneTiltIcon, PhoneIcon } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useAccount } from '../account/session'
import { api } from '../api'
import { dayLabel, dayOf, days, possessive, rupees, timeOf } from '../lib/format'
import { ease } from '../lib/motion'
import { normalizePhone, showPhone } from '../lib/phone'
import { problems } from '../lib/problems'
import { errorKind, useResource, useShop } from '../lib/shop'
import type { Entry, EntryType, LedgerCustomer } from '../lib/types'
import { AmountPad, Avatar, Money, Problem, RowBones } from '../ui/parts'
import { PhoneField } from '../ui/PhoneField'
import { Sheet } from '../ui/Sheet'
import { Snow } from '../ui/Snow'
import { ReminderSheet } from './ReminderSheet'
import { useShell } from './ShellContext'

/** A pen stroke through a cancelled amount. */
function Strike() {
  return (
    <svg className="strike" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
      <path
        d="M1 7C18 3 30 9 47 6S78 3 99 5" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function EntryRow({ e, isNew }: { e: Entry; isNew: boolean }) {
  const gave = e.type === 'credit'
  const amount = (
    <>
      <span className="sr-only">{gave ? 'You gave ' : 'You got '}</span>
      <span className="cell-money">
        <Money value={e.amount} />
        {e.voided && <Strike />}
      </span>
    </>
  )
  return (
    <motion.li
      className={e.voided ? 'entry voided' : 'entry'}
      initial={isNew ? { opacity: 0, y: 24 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease }}
    >
      {isNew && (
        <motion.span
          className="fresh" aria-hidden="true"
          initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 1.8, delay: 0.6 }}
        />
      )}
      <time dateTime={e.ts}>{timeOf(e.ts)}</time>
      <span className="entry-note">
        {e.note || (gave ? 'Credit' : 'Payment')}
        {e.voided && <small>{e.voided_reason ? `Cancelled: ${e.voided_reason}` : 'Cancelled'}</small>}
      </span>
      <span className="cell due">{gave && amount}</span>
      <span className="cell got">{!gave && amount}</span>
    </motion.li>
  )
}

function NewEntry({ customer, type, onClose }: { customer: LedgerCustomer; type: EntryType; onClose: () => void }) {
  const { noteSaved } = useShop()
  const { toast } = useShell()
  const [amount, setAmount] = useState(0)
  const [state, setState] = useState<{ busy: boolean; wrong?: string }>({ busy: false })

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!amount || state.busy) return
    const note = String(new FormData(e.currentTarget).get('note') ?? '').trim()
    setState({ busy: true })
    try {
      const saved = await api.saveEntry({ action: type, customer_id: customer.customer_id, amount, note, transcript: '' })
      noteSaved({ customerId: customer.customer_id, entryId: saved.entry_id })
      onClose()
      toast({
        text: `Saved to ${possessive(customer.name)} khata`,
        detail: `${type === 'credit' ? 'You gave' : 'You got'} ${rupees(amount)}`,
      })
    } catch (cause) {
      const kind = errorKind(cause)
      // A lost reply may still have been saved, so say so instead of inviting a second tap.
      setState({ busy: false, wrong: problems[kind === 'timeout' || kind === 'offline' ? 'unsure' : kind] })
    }
  }
  return (
    <form className="stack" onSubmit={(e) => void save(e)}>
      <AmountPad value={amount} onChange={setAmount} />
      <div className="field">
        <label htmlFor="note">What for (optional)</label>
        <input id="note" name="note" autoComplete="off" maxLength={80} placeholder="Rice, 2 kg…" />
        <p className="wrong" role="alert">
          {state.wrong}
        </p>
      </div>
      <button
        type="submit" className={`btn wide ${type === 'credit' ? 'btn-main' : 'btn-got'}`}
        disabled={!amount || state.busy}
      >
        {state.busy ? 'Saving…' : amount ? `Save ${rupees(amount)}` : 'Enter an amount'}
      </button>
    </form>
  )
}

function EditPhone({ customer, onClose }: { customer: LedgerCustomer; onClose: () => void }) {
  const { ledger } = useShop()
  const { toast } = useShell()
  const [tel, setTel] = useState(customer.phone ? showPhone(customer.phone) : '')
  const [state, setState] = useState<{ busy: boolean; wrong?: string }>({ busy: false })

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const phone = normalizePhone(tel)
    const other = ledger.data?.customers.find((c) => c.phone === phone && c.customer_id !== customer.customer_id)
    if (!phone) return setState({ busy: false, wrong: 'Enter a 10-digit mobile number.' })
    if (other) return setState({ busy: false, wrong: `This number is already saved for ${other.name}.` })
    setState({ busy: true })
    try {
      await api.setPhone(customer.customer_id, phone)
      await ledger.reload()
      onClose()
      toast({ text: `Phone number saved for ${customer.name}`, detail: showPhone(phone) })
    } catch (cause) {
      const kind = errorKind(cause)
      setState({ busy: false, wrong: kind === 'input' ? 'This number could not be saved. Check it and try again.' : problems[kind] })
    }
  }
  return (
    <form className="stack" noValidate onSubmit={(e) => void save(e)}>
      <PhoneField
        id="phone" value={tel} wrong={state.wrong}
        onChange={(value) => {
          setTel(value)
          setState({ busy: false })
        }}
      />
      <button type="submit" className="btn btn-main wide" disabled={state.busy || !tel.trim()}>
        {state.busy ? 'Saving…' : 'Save number'}
      </button>
    </form>
  )
}

function Report({ customer, entries }: { customer: LedgerCustomer; entries: Entry[] }) {
  const { shopName } = useAccount()
  const [copied, setCopied] = useState(false)
  const live = entries.filter((e) => !e.voided)
  const sum = (t: EntryType) => live.reduce((s, e) => (e.type === t ? s + e.amount : s), 0)
  const lines = live.map(
    (e) => `${dayLabel(e.ts)}: ${e.type === 'credit' ? 'took' : 'paid'} ${rupees(e.amount)}${e.note ? ` (${e.note})` : ''}`,
  )
  const text = [`${possessive(customer.name)} khata at ${shopName}`, ...lines, `Balance: ${rupees(customer.balance)}`].join('\n')
  const rows: [string, string, string?][] = [
    ['You gave', rupees(sum('credit')), 'due'],
    ['You got', rupees(sum('payment')), 'got'],
    ['Entries', String(live.length)],
    [customer.balance < 0 ? 'Credit' : 'Balance', rupees(customer.balance)],
  ]
  return (
    <>
      <dl className="facts report">
        {rows.map(([label, value, tone]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={`num ${tone ?? ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button" className="btn btn-main wide"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}
      >
        {copied ? <CheckIcon size={20} /> : <CopyIcon size={20} />}
        <span role="status">{copied ? 'Copied' : 'Copy statement'}</span>
      </button>
    </>
  )
}

export function Customer() {
  const { id = '' } = useParams()
  const { ledger, version, lastSaved, findCustomer, kept, phones } = useShop()
  const customer = findCustomer(id)
  // `version` is a dependency on purpose: a save anywhere makes this list out of date.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => api.getEntries(id), [id, version])
  const { data, error, reload } = useResource(load, kept, id)
  const [adding, setAdding] = useState<EntryType | null>(null)
  const [reminding, setReminding] = useState(false)
  const [report, setReport] = useState(false)
  const [calling, setCalling] = useState(false)

  const groups = useMemo(() => {
    const byDay = new Map<string, Entry[]>()
    for (const e of data?.entries ?? []) {
      const key = dayOf(e.ts)
      byDay.set(key, [...(byDay.get(key) ?? []), e])
    }
    return [...byDay.entries()]
  }, [data])

  const missing = ledger.data && !customer
  const balance = customer?.balance ?? 0
  return (
    <>
      <header className="bar on-red">
        <Snow faint />
        <div className="bar-row">
          <Link to="/app/ledger" className="icon-btn back" aria-label="Back to ledger">
            <ArrowLeftIcon size={22} />
          </Link>
          {customer && <Avatar name={customer.name} about={customer.description} size={36} />}
          <div className="bar-name">
            <h1>{customer?.name ?? (missing ? 'Not found' : 'Customer')}</h1>
            {customer?.description && <p>{customer.description}</p>}
          </div>
          {customer && phones && (
            <button
              type="button" className="bar-phone num" onClick={() => setCalling(true)}
              aria-label={customer.phone ? `Change phone number ${showPhone(customer.phone)}` : 'Add phone number'}
            >
              <PhoneIcon size={16} /> {customer.phone ? showPhone(customer.phone) : 'Add phone'}
            </button>
          )}
        </div>
        {customer && (
          <div className="balance">
            <p>
              {balance > 0
                ? `${customer.name} will give you`
                : balance < 0
                  ? `You will give ${customer.name}`
                  : `${customer.name} owes nothing`}
            </p>
            <p className={`balance-big ${balance > 0 ? 'due' : 'got'}`}>
              <Money value={balance} />
            </p>
            {customer.overdue && (
              <p className="overdue">
                <i aria-hidden="true" /> Overdue · {days(customer.days_since_last_entry)}
              </p>
            )}
            <div className="balance-do">
              <button type="button" className="btn btn-soft small" disabled={balance <= 0} onClick={() => setReminding(true)}>
                <PaperPlaneTiltIcon size={18} /> Remind
              </button>
              <button type="button" className="btn btn-soft small" disabled={!data} onClick={() => setReport(true)}>
                <ChartBarIcon size={18} /> Report
              </button>
            </div>
          </div>
        )}
        {!customer && !missing && <span className="balance" style={{ height: 166 }} />}
      </header>

      <div className="paper khata with-actions">
        {missing && (
          <div className="blank">
            <p>This customer is not in your khata.</p>
            <Link className="btn btn-main small" to="/app/ledger">
              Open ledger
            </Link>
          </div>
        )}
        {!missing && (
          <>
            {groups.length > 0 && (
              <div className="entry-head" aria-hidden="true">
                <span>Entries</span>
                <span>You gave</span>
                <span>You got</span>
              </div>
            )}
            {!data && error && <Problem onRetry={() => void reload()}>{problems[error]}</Problem>}
            {!data && !error && <RowBones rows={3} />}
            {data && !groups.length && (
              <div className="blank">
                <p>No entries yet. Add the first one below.</p>
              </div>
            )}
            {groups.map(([day, list]) => (
              <section key={day}>
                <h2 className="group entry-day">{dayLabel(list[0]?.ts ?? day)}</h2>
                <ul className="entries">
                  {list.map((e) => (
                    <EntryRow key={e.entry_id} e={e} isNew={e.entry_id === lastSaved?.entryId} />
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>

      {customer && (
        <>
          <div className="actions-dock">
            <button type="button" className="btn btn-main" onClick={() => setAdding('credit')}>
              You gave ₹
            </button>
            <button type="button" className="btn btn-got" onClick={() => setAdding('payment')}>
              You got ₹
            </button>
          </div>
          <Sheet
            open={adding !== null}
            title={adding === 'payment' ? `You got from ${customer.name}` : `You gave ${customer.name}`}
            onClose={() => setAdding(null)}
          >
            {adding && <NewEntry customer={customer} type={adding} onClose={() => setAdding(null)} />}
          </Sheet>
          <Sheet open={report} title={`${possessive(customer.name)} report`} onClose={() => setReport(false)}>
            <Report customer={customer} entries={data?.entries ?? []} />
          </Sheet>
          <Sheet open={calling} title={customer.phone ? 'Change phone number' : 'Add phone number'} onClose={() => setCalling(false)}>
            <EditPhone customer={customer} onClose={() => setCalling(false)} />
          </Sheet>
          <ReminderSheet to={reminding ? customer : null} onClose={() => setReminding(false)} />
        </>
      )}
    </>
  )
}
