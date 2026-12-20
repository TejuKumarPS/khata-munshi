import { ArrowsClockwiseIcon, ClockIcon, PaperPlaneTiltIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { ago, days, dayOf } from '../lib/format'
import { snooze, SNOOZE_DAYS, useNotes, wake } from '../lib/local'
import { spring } from '../lib/motion'
import { problems } from '../lib/problems'
import { useBuilt, useShop } from '../lib/shop'
import type { Reminder } from '../lib/types'
import { Picture } from '../ui/Picture'
import { Avatar, Money, Problem } from '../ui/parts'
import { Snow } from '../ui/Snow'
import { ReminderSheet, type Owing } from './ReminderSheet'
import { useShell } from './ShellContext'

const daysAgo = (t: number) => Math.round((Date.parse(dayOf(Date.now())) - Date.parse(dayOf(t))) / 86_400_000)

function Card({ r, last, onSend }: { r: Reminder; last: number | undefined; onSend: () => void }) {
  const { findCustomer } = useShop()
  const { toast } = useShell()
  const about = findCustomer(r.customer_id)?.description ?? ''
  return (
    <motion.li
      layout="position"
      className="remind glass light"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 80, transition: { duration: 0.2 } }}
      transition={spring}
    >
      <Link to={`/app/ledger/${r.customer_id}`} className="remind-who">
        <Avatar name={r.name} about={about} />
        <span>
          <strong>{r.name}</strong>
          <small>{about}</small>
        </span>
        <Money value={r.balance} className="due" />
      </Link>
      <dl>
        <div>
          <dt>Overdue</dt>
          <dd className="num">{days(r.days_since_last_entry)}</dd>
        </div>
        <div>
          <dt>Last reminded</dt>
          <dd>{last ? ago(daysAgo(last)) : 'Not yet'}</dd>
        </div>
      </dl>
      <div className="pair">
        <button
          type="button"
          className="btn btn-plain small"
          aria-label={`Snooze ${r.name} for ${SNOOZE_DAYS} days`}
          onClick={() => {
            snooze(r.customer_id)
            toast({
              text: `${r.name} snoozed`,
              detail: `Back in ${SNOOZE_DAYS} days`,
              action: { label: 'Undo', run: () => wake(r.customer_id) },
            })
          }}
        >
          <ClockIcon size={18} /> Snooze
        </button>
        <button type="button" className="btn btn-main small" aria-label={`Send reminder to ${r.name}`} onClick={onSend}>
          <PaperPlaneTiltIcon size={18} weight="fill" /> Send reminder
        </button>
      </div>
    </motion.li>
  )
}

export function Reminders() {
  const { data, error, loading, reload } = useBuilt(api.getReminders, api.refreshReminders)
  const notes = useNotes()
  const [to, setTo] = useState<Owing | null>(null)
  const [now] = useState(Date.now)

  const all = data?.reminders ?? []
  const asleep = all.filter((r) => (notes.snoozed[r.customer_id] ?? 0) > now)
  const awake = all.filter((r) => !asleep.includes(r))
  const total = awake.reduce((s, r) => s + r.balance, 0)

  return (
    <>
      <header className="bar on-red">
        <Snow faint />
        <div className="bar-row">
          <h1>Reminders</h1>
          <button
            type="button" className={loading ? 'icon-btn spin' : 'icon-btn'} aria-label="Refresh reminders" disabled={loading}
            onClick={() => void reload(api.refreshReminders)}
          >
            <ArrowsClockwiseIcon size={22} />
          </button>
        </div>
        <p className="bar-note">
          {data
            ? awake.length
              ? <><Money value={total} /> pending from {awake.length === 1 ? '1 customer' : `${awake.length} customers`}</>
              : 'You are all caught up'
            : 'Customers with no entry for a week or more'}
        </p>
      </header>
      <div className="paper plain">
        {error && <Problem onRetry={() => void reload()}>{problems[error]}</Problem>}
        {!data && !error && (
          <div className="cards" role="status" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <span key={i} className="bone" style={{ height: 172, borderRadius: 12 }} />
            ))}
          </div>
        )}
        {awake.length > 0 && (
          <ul className="cards">
            <AnimatePresence initial={false} mode="popLayout">
              {awake.map((r) => (
                <Card key={r.customer_id} r={r} last={notes.reminded[r.customer_id]} onSend={() => setTo(r)} />
              ))}
            </AnimatePresence>
          </ul>
        )}
        {data && !awake.length && (
          <div className="blank">
            <Picture name="dadaji" alt="" width={854} height={1200} className="blank-art" />
            <p>No one to remind today.</p>
          </div>
        )}
        {asleep.length > 0 && (
          <section className="asleep" aria-label="Snoozed">
            <h2 className="group">Snoozed</h2>
            <ul>
              {asleep.map((r) => (
                <li key={r.customer_id}>
                  <span>{r.name}</span>
                  <Money value={r.balance} />
                  <button type="button" onClick={() => wake(r.customer_id)} aria-label={`Wake ${r.name}`}>
                    Wake
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <ReminderSheet to={to} onClose={() => setTo(null)} />
    </>
  )
}
