import { ArrowsClockwiseIcon, GearSixIcon, PlayIcon, StopIcon } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api'
import { stopPlayback, unlockAudio } from '../audio'
import { dayOf, fullDay, rupees, timeOf } from '../lib/format'
import { ease } from '../lib/motion'
import { problems } from '../lib/problems'
import { say } from '../lib/say'
import { daySummary } from '../lib/sentences'
import { useBuilt, useResource, useShop } from '../lib/shop'
import type { Entry, LedgerCustomer, Summary } from '../lib/types'
import { Avatar, CountUp, Money, Problem, RowBones } from '../ui/parts'
import { Snow } from '../ui/Snow'
import { Settings } from './Settings'

interface Line extends Entry {
  who: LedgerCustomer
}

/** Today's entries. The API lists entries by customer, so this asks only for people active today. */
async function linesFor(people: LedgerCustomer[]): Promise<{ lines: Line[]; newcomers: number }> {
  const today = dayOf(Date.now())
  const isToday = (e: Entry) => dayOf(e.ts) === today
  const books = await Promise.all(
    people
      .filter((c) => c.last_entry_ts && dayOf(c.last_entry_ts) === today)
      .map(async (who) => ({ who, entries: (await api.getEntries(who.customer_id)).entries })),
  )
  return {
    lines: books
      .flatMap(({ who, entries }) => entries.filter(isToday).map((e) => ({ ...e, who })))
      .sort((a, b) => b.ts.localeCompare(a.ts)),
    // Someone whose whole history is from today joined today.
    newcomers: books.filter(({ entries }) => entries.every(isToday)).length,
  }
}

function ReadAloud({ summary }: { summary: Summary }) {
  const [playing, setPlaying] = useState(false)
  const run = useRef(0)
  useEffect(
    () => () => {
      run.current += 1
      stopPlayback()
    },
    [],
  )
  const toggle = async () => {
    const id = ++run.current
    stopPlayback()
    if (playing) return setPlaying(false)
    unlockAudio()
    setPlaying(true)
    await say(daySummary(summary.total_credit, summary.total_paid, summary.total_due), () => run.current === id)
    if (run.current === id) setPlaying(false)
  }
  return (
    <button type="button" className="btn btn-soft small" onClick={() => void toggle()}>
      {playing ? <StopIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
      {playing ? 'Stop' : 'Hear the day'}
    </button>
  )
}

export function Today() {
  const { ledger, kept } = useShop()
  const { data, error, loading, reload } = useBuilt(api.getSummary, api.refreshSummary)
  const people = ledger.data?.customers
  const load = useCallback(() => linesFor(people ?? []), [people])
  const day = useResource(load, kept, 'today')
  const [settings, setSettings] = useState(false)

  const top = [...(people ?? [])].filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 3)
  const most = top[0]?.balance ?? 1
  const lines = day.data?.lines

  return (
    <>
      <header className="bar on-red">
        <Snow faint />
        <div className="bar-row">
          <div className="bar-name">
            <h1>Today</h1>
            <p>{fullDay(Date.now())}</p>
          </div>
          <button
            type="button" className={loading ? 'icon-btn spin' : 'icon-btn'} aria-label="Refresh today" disabled={loading}
            onClick={() => void Promise.all([reload(api.refreshSummary), ledger.reload()])}
          >
            <ArrowsClockwiseIcon size={22} />
          </button>
          <button type="button" className="icon-btn" aria-label="Settings" onClick={() => setSettings(true)}>
            <GearSixIcon size={22} />
          </button>
        </div>
        <dl className="tiles">
          <div>
            <dt>Collected</dt>
            <dd className="got">
              <CountUp value={data?.total_paid ?? 0} from={data?.total_paid} format={rupees} />
            </dd>
          </div>
          <div>
            <dt>Given</dt>
            <dd className="due">
              <CountUp value={data?.total_credit ?? 0} from={data?.total_credit} format={rupees} />
            </dd>
          </div>
          <div>
            <dt>New customers</dt>
            <dd>
              <CountUp value={day.data?.newcomers ?? 0} from={day.data?.newcomers} />
            </dd>
          </div>
        </dl>
      </header>

      <div className="paper khata two">
        {error && <Problem onRetry={() => void reload()}>{problems[error]}</Problem>}
        {data && (
          <div className="total-line">
            <p>
              Total to collect
              <strong className="num">{rupees(data.total_due)}</strong>
            </p>
            <ReadAloud summary={data} />
          </div>
        )}

        <section aria-labelledby="t-entries">
          <h2 className="group" id="t-entries">
            Today’s entries
          </h2>
          {day.error && <Problem onRetry={() => void day.reload()}>{problems[day.error]}</Problem>}
          {(!people || !lines) && !day.error && <RowBones rows={2} />}
          {people && lines && !lines.length && (
            <div className="nothing">
              <p>Nothing written today yet.</p>
              <Link className="btn btn-soft small" to="/app/speak">
                Speak an entry
              </Link>
            </div>
          )}
          {lines && lines.length > 0 && (
            <ol className="timeline">
              {lines.map((e) => (
                <li key={e.entry_id} className={e.voided ? 'voided' : undefined}>
                  <time dateTime={e.ts}>{timeOf(e.ts)}</time>
                  <Link to={`/app/ledger/${e.who.customer_id}`}>
                    <span>
                      <strong>{e.who.name}</strong>
                      <small>{e.voided ? 'Cancelled' : e.note || (e.type === 'credit' ? 'Credit' : 'Payment')}</small>
                    </span>
                    <span className="row-money">
                      <Money value={e.amount} className={e.type === 'credit' ? 'due' : 'got'} />
                      <small>{e.type === 'credit' ? 'You gave' : 'You got'}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        {top.length > 0 && (
          <section aria-labelledby="t-most">
            <h2 className="group" id="t-most">
              Who owes the most
            </h2>
            <ol className="most">
              {top.map((c, i) => (
                <li key={c.customer_id}>
                  <Link to={`/app/ledger/${c.customer_id}`}>
                    <Avatar name={c.name} about={c.description} />
                    <span>
                      <strong>{c.name}</strong>
                      <small>{c.description}</small>
                    </span>
                    <Money value={c.balance} />
                    <i className="meter" aria-hidden="true">
                      <motion.b
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: c.balance / most }}
                        transition={{ duration: 0.7, delay: 0.1 + i * 0.06, ease }}
                      />
                    </i>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <Settings open={settings} onClose={() => setSettings(false)} />
    </>
  )
}
