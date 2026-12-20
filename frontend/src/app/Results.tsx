import { MicrophoneIcon, PencilSimpleIcon, SpeakerHighIcon } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { useState, type FormEvent } from 'react'
import { possessive, rupees } from '../lib/format'
import { glide } from '../lib/motion'
import { normalizePhone } from '../lib/phone'
import { problems } from '../lib/problems'
import { owes } from '../lib/sentences'
import { useShop } from '../lib/shop'
import type { Action, CustomerRef } from '../lib/types'
import { AmountPad, Avatar, Check, Money } from '../ui/parts'
import { PhoneField } from '../ui/PhoneField'
import { Wave } from '../ui/Wave'
import { ANSWER_MS, type Listen, type Phase, type VoiceFlow } from '../voice/useVoiceFlow'

function Heard({ text }: { text: string }) {
  return text ? <p className="heard">You said “{text}”</p> : null
}

function Who({ customer }: { customer: CustomerRef }) {
  return (
    <div className="entry-card">
      <Avatar name={customer.name} about={customer.description} size={44} />
      <p>
        <strong>{customer.name}</strong>
        <span>{customer.description}</span>
      </p>
    </div>
  )
}

/** What the spoken-answer step is doing, with a bar that runs down while the mic is open. */
function ListenLine({ listen, flow, ask, typed }: {
  listen: Listen
  flow: VoiceFlow
  ask: string
  /** The answer has to be typed, so the mic is not offered. */
  typed?: boolean
}) {
  if (listen === 'off' || listen === 'tap') {
    return (
      <div className="listen">
        {listen === 'tap' && <span className="tap-hint" role="status">Please tap your answer</span>}
        {listen === 'off' && (
          <button type="button" onClick={flow.replay}>
            <SpeakerHighIcon size={18} /> Hear it
          </button>
        )}
        {!typed && (
          <button type="button" onClick={flow.answer}>
            <MicrophoneIcon size={18} /> Answer by voice
          </button>
        )}
      </div>
    )
  }
  const text = {
    speaking: 'Reading it back…',
    listening: ask,
    thinking: 'Checking your answer…',
    retry: 'I missed that. Once more…',
  }[listen]
  return (
    <div className="listen live">
      <span role="status">{text}</span>
      <Wave mode={listen === 'listening' ? 'live' : listen === 'speaking' ? 'speaking' : 'busy'} />
      {listen === 'listening' && <i className="countdown" style={{ animationDuration: `${ANSWER_MS}ms` }} />}
    </div>
  )
}

const verb: Record<Action, string> = {
  credit: 'You gave',
  payment: 'You got',
  change_amount: 'Change to',
  cancel_last: 'Cancel entry of',
}

/** Two choices with a pill that slides between them. */
export function GaveGot({ value, onChange }: { value: Action; onChange: (a: 'credit' | 'payment') => void }) {
  return (
    <div className="switch" role="group" aria-label="Type of entry">
      {(['credit', 'payment'] as const).map((a) => (
        <button key={a} type="button" aria-pressed={value === a} onClick={() => onChange(a)}>
          {value === a && <motion.span layoutId="switch" className="switch-pill" transition={glide} />}
          <span>{verb[a]}</span>
        </button>
      ))}
    </div>
  )
}

function Ready({ phase, flow }: { phase: Extract<Phase, { name: 'confirming' }>; flow: VoiceFlow }) {
  const { draft, listen } = phase
  const [editing, setEditing] = useState<{ action: Action; amount: number; at: number } | null>(null)
  const { customer, action, target } = draft
  const amount = (action === 'cancel_last' ? target?.amount : draft.amount) ?? 0
  const isGot = (action === 'change_amount' ? target?.type : action) === 'payment'
  const several = draft.more.length > 0
  /** One sentence about more than one customer. */
  const others = draft.more.some((m) => m.customer)
  const lines = [
    { action, amount, note: draft.note, customer, after: draft.balanceAfter },
    ...draft.more.map((m) => ({ ...m, customer: m.customer ?? customer, after: m.balance_after })),
  ]
  const edit = (a: Action, n: number, at = 0) => {
    flow.hold()
    setEditing({ action: a, amount: n, at })
  }

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          flow.revise(editing.action, editing.amount, editing.at)
          setEditing(null)
        }}
      >
        <p className="sheet-title">Edit entry for {(draft.more[editing.at - 1]?.customer ?? customer).name}</p>
        {action !== 'change_amount' && (
          <GaveGot value={editing.action} onChange={(a) => setEditing({ ...editing, action: a })} />
        )}
        <AmountPad value={editing.amount} onChange={(n) => setEditing({ ...editing, amount: n })} />
        <button type="submit" className="btn btn-main wide" disabled={!editing.amount}>
          Done
        </button>
      </form>
    )
  }
  return (
    <>
      <Heard text={draft.transcript} />
      {draft.notice && <p className="notice">{draft.notice}</p>}
      {!others && <Who customer={customer} />}
      {several ? (
        <ul className="several">
          {lines.map((line, at) => (
            <li key={at}>
              {others && <Who customer={line.customer} />}
              <button type="button" onClick={() => edit(line.action, line.amount, at)} aria-label={`Edit ${verb[line.action]} ${rupees(line.amount)}`}>
                <span className={`big ${line.action === 'payment' ? 'got' : 'due'}`}>
                  <span>{verb[line.action]}</span> <Money value={line.amount} />
                </span>
                {line.note && <small>For {line.note}</small>}
                <PencilSimpleIcon size={18} />
              </button>
              {others && line.after != null && (
                <small>{line.after < 0 ? 'Credit after this' : 'Will owe after this'} {rupees(line.after)}</small>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={`big ${isGot ? 'got' : 'due'}`}>
          <span>{verb[action]}</span> <Money value={amount} />
        </p>
      )}
      <dl className="facts">
        {action === 'change_amount' && target && (
          <div>
            <dt>It was</dt>
            <dd className="num">{rupees(target.amount)}</dd>
          </div>
        )}
        {draft.note && !several && (
          <div>
            <dt>For</dt>
            <dd>{draft.note}</dd>
          </div>
        )}
        {draft.balanceAfter !== null && !others && (
          <div>
            <dt>{draft.balanceAfter < 0 ? 'Credit after this' : 'Will owe after this'}</dt>
            <dd className={`num${draft.balanceAfter < 0 ? ' got' : ''}`}>{rupees(draft.balanceAfter)}</dd>
          </div>
        )}
      </dl>
      <ListenLine listen={listen} flow={flow} ask="Say yes or no" />
      <div className={`pair${listen === 'tap' ? ' tap-now' : ''}`}>
        <button
          type="button"
          className="btn btn-plain"
          onClick={() => {
            if (action === 'cancel_last' || several) return flow.cancel()
            edit(action, amount)
          }}
        >
          {action === 'cancel_last' ? 'Keep it' : several ? 'Cancel' : 'Edit'}
        </button>
        <button type="button" className="btn btn-main" onClick={flow.accept}>
          Confirm
        </button>
      </div>
    </>
  )
}

function NewPerson({ phase, flow }: { phase: Extract<Phase, { name: 'confirming_new' }>; flow: VoiceFlow }) {
  const { draft, listen } = phase
  const [wrong, setWrong] = useState('')
  const made = draft.createdId !== undefined

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!made && !normalizePhone(draft.phone) && (draft.asking || draft.phone.trim())) {
      setWrong(draft.asking ? 'Enter a 10-digit mobile number, or skip it.' : 'Enter a 10-digit mobile number.')
      return
    }
    flow.accept()
  }
  return (
    <form onSubmit={save} noValidate>
      <Heard text={draft.transcript} />
      <p className="sheet-title">Add {draft.name || 'them'} as a new customer?</p>
      <div className="stack">
        <div className="field">
          <label htmlFor="new-name">Name</label>
          <input
            id="new-name" name="customer" autoComplete="off" spellCheck={false} maxLength={40}
            value={draft.name} disabled={made} onChange={(e) => flow.fill({ name: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="new-about">How you know them (optional)</label>
          <input
            id="new-about" name="about" autoComplete="off" maxLength={60} placeholder="Tailor, 2nd floor…"
            value={draft.description} disabled={made} onChange={(e) => flow.fill({ description: e.target.value })}
          />
        </div>
        <PhoneField
          id="new-phone" value={draft.phone} wrong={wrong || draft.wrong} disabled={made}
          onChange={(phone) => {
            setWrong('')
            flow.fill({ phone })
          }}
          onName={(name) => {
            if (!draft.name.trim()) flow.fill({ name })
          }}
        />
      </div>
      {[draft, ...draft.more].map((line, i) => (
        <p key={i} className={`big ${line.action === 'payment' ? 'got' : 'due'}`}>
          <span>{verb[line.action]}</span> <Money value={line.amount} />
        </p>
      ))}
      <ListenLine listen={listen} flow={flow} ask="Say yes or no" typed={draft.asking} />
      <div className={`pair${listen === 'tap' ? ' tap-now' : ''}`}>
        {draft.asking ? (
          <button
            type="button" className="btn btn-plain" disabled={!draft.name.trim()}
            onClick={() => {
              flow.fill({ phone: '' })
              flow.accept()
            }}
          >
            Skip number
          </button>
        ) : (
          <button type="button" className="btn btn-plain" onClick={flow.cancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-main" disabled={!draft.name.trim()}>
          Add and save
        </button>
      </div>
    </form>
  )
}

/** Only the amount is missing. Say it, or use the keypad. */
function AskAmount({ phase, flow }: { phase: Extract<Phase, { name: 'asking_amount' }>; flow: VoiceFlow }) {
  const { need, listen, title } = phase
  const [amount, setAmount] = useState(0)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (amount) flow.fillAmount(amount)
      }}
    >
      <Heard text={need.transcript} />
      <p className="sheet-title">{title}</p>
      {need.note && <p className="soft">For {need.note}</p>}
      <ListenLine listen={listen} flow={flow} ask="Say the amount, or tap it" />
      <div className={listen === 'tap' ? 'tap-now' : undefined}>
        <AmountPad
          value={amount}
          onChange={(n) => {
            flow.hold()
            setAmount(n)
          }}
        />
      </div>
      <button type="submit" className="btn btn-main wide" disabled={!amount}>
        Next
      </button>
    </form>
  )
}

/** They gave more than they owed: was the rest handed back, or does it stay for next time? */
function TooMuch({ phase, flow }: { phase: Extract<Phase, { name: 'overpaid' }>; flow: VoiceFlow }) {
  const { draft, over, listen, title } = phase
  return (
    <>
      <Heard text={draft.transcript} />
      <p className="sheet-title">{title}</p>
      <dl className="facts">
        <div>
          <dt>{over.customer.name} owed</dt>
          <dd className="num">{rupees(over.due)}</dd>
        </div>
        <div>
          <dt>Gave you</dt>
          <dd className="num got">{rupees(over.gave)}</dd>
        </div>
      </dl>
      <ListenLine listen={listen} flow={flow} ask="Say yes, or keep it" />
      <div className={`choices${listen === 'tap' ? ' tap-now' : ''}`}>
        <button type="button" className="btn btn-main wide" onClick={() => flow.handleExtra('back')}>
          Gave {rupees(over.extra)} back
        </button>
        <button type="button" className="btn btn-plain wide" onClick={() => flow.handleExtra('keep')}>
          Keep {rupees(over.extra)} for next time
        </button>
      </div>
    </>
  )
}

/** One view for each thing the voice flow can end in. */
export function Result({ phase, flow, onType }: { phase: Phase; flow: VoiceFlow; onType: () => void }) {
  const { findCustomer } = useShop()
  switch (phase.name) {
    case 'confirming':
      return <Ready phase={phase} flow={flow} />
    case 'confirming_new':
      return <NewPerson phase={phase} flow={flow} />
    case 'asking_amount':
      return <AskAmount phase={phase} flow={flow} />
    case 'overpaid':
      return <TooMuch phase={phase} flow={flow} />
    case 'choosing': {
      const { choice, listen } = phase
      return (
        <>
          <Heard text={choice.transcript} />
          <p className="sheet-title">Which {choice.candidates[0]?.name}?</p>
          <ul className={`picks${listen === 'tap' ? ' tap-now' : ''}`}>
            {choice.candidates.map((c) => {
              const balance = findCustomer(c.id)?.balance
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => flow.pick(c)}>
                    <Avatar name={c.name} about={c.description} />
                    <span>
                      <strong>{c.name}</strong>
                      <small>{c.description}</small>
                    </span>
                    {balance !== undefined && <Money value={balance} className={balance < 0 ? 'got' : 'due'} />}
                  </button>
                </li>
              )
            })}
          </ul>
          <ListenLine listen={listen} flow={flow} ask="Say which one, or tap" />
        </>
      )
    }
    case 'answering': {
      const { customer, balance, transcript, text } = phase
      return (
        <>
          <Heard text={transcript} />
          <Who customer={customer} />
          {balance === null ? (
            <p className="sheet-title">{text}</p>
          ) : (
            <>
              <p className={`big ${balance > 0 ? 'due' : 'got'}`} aria-hidden="true">
                <span>{balance > 0 ? 'Owes you' : balance < 0 ? 'Has credit' : 'Owes nothing'}</span>{' '}
                {balance !== 0 && <Money value={balance} />}
              </p>
              <p className="sr-only">{owes(customer, balance)}</p>
            </>
          )}
          <button type="button" className="btn btn-main wide" onClick={flow.cancel}>
            Done
          </button>
        </>
      )
    }
    case 'saying': {
      const { said } = phase
      return (
        <>
          <Heard text={said.transcript} />
          <p className="sheet-title">{said.text}</p>
          {said.listen ? (
            <div className="pair">
              <button type="button" className="btn btn-plain" onClick={onType}>
                Type instead
              </button>
              <button type="button" className="btn btn-main" onClick={flow.startMic}>
                Answer
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-main wide" onClick={flow.cancel}>
              Done
            </button>
          )}
        </>
      )
    }
    case 'unclear':
      return (
        <>
          <p className="sheet-title">I didn’t catch that</p>
          <Heard text={phase.transcript} />
          <p className="soft">Say a name and an amount, like “Lakshmi took 150 on credit”.</p>
          <div className="pair">
            <button type="button" className="btn btn-plain" onClick={onType}>
              Type instead
            </button>
            <button type="button" className="btn btn-main" onClick={flow.startMic}>
              Try again
            </button>
          </div>
        </>
      )
    case 'error':
      return (
        <div role="alert">
          {phase.unsaved && phase.kind !== 'unsure' && (
            <p className="notice">{possessive(phase.unsaved)} entry was not saved.</p>
          )}
          <p className="sheet-title">{problems[phase.kind]}</p>
          <div className="pair">
            <button type="button" className="btn btn-plain" onClick={phase.kind === 'unsure' ? flow.cancel : onType}>
              {phase.kind === 'unsure' ? 'Close' : 'Type instead'}
            </button>
            {phase.retry && (
              <button type="button" className="btn btn-main" onClick={phase.retry}>
                Retry
              </button>
            )}
          </div>
        </div>
      )
    case 'saving':
      return (
        <div className="done-step" role="status">
          <Wave mode="busy" />
          <p>Saving…</p>
        </div>
      )
    case 'saved':
      return (
        <div className="done-step got" role="status">
          <Check />
          <p>Saved</p>
        </div>
      )
    default:
      return null
  }
}
