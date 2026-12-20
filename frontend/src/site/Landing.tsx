import '../styles/app.css'
import { startTransition, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { rupees } from '../lib/format'
import { Picture } from '../ui/Picture'
import { Avatar, CountUp, Money } from '../ui/parts'
import { Snow } from '../ui/Snow'
import { Assistant } from './Assistant'
import { Faq } from './Faq'
import { Features } from './Features'
import { Hero } from './Hero'
import { Rise } from './Rise'
import { START } from './start'
import { Story } from './Story'

const OWING = [
  { name: 'Ramesh', about: 'bhaiya, B-block', balance: 1200 },
  { name: 'Vikram', about: 'gym trainer', balance: 950 },
  { name: 'Aslam', about: 'rickshaw wala', balance: 640 },
]

function Day() {
  return (
    <section className="day">
      <Rise>
        <h2>Your day at a glance</h2>
        <p>Open Today when you pull the shutter down, or have it read the day out to you.</p>
      </Rise>
      <Rise className="day-card" i={1}>
        <p className="day-total">
          Total to collect
          <strong>
            <CountUp value={4515} format={rupees} />
          </strong>
        </p>
        <dl className="day-nums">
          <div>
            <dt>Collected</dt>
            <dd className="got">
              <CountUp value={1350} format={rupees} />
            </dd>
          </div>
          <div>
            <dt>Given</dt>
            <dd className="due">
              <CountUp value={780} format={rupees} />
            </dd>
          </div>
          <div>
            <dt>New customers</dt>
            <dd>
              <CountUp value={2} />
            </dd>
          </div>
        </dl>
        <ul>
          {OWING.map((c) => (
            <li key={c.name}>
              <Avatar name={c.name} about={c.about} />
              <span>
                <strong>{c.name}</strong>
                <small>{c.about}</small>
              </span>
              <Money value={c.balance} className="due" />
            </li>
          ))}
        </ul>
        <p className="day-note">Numbers from a sample shop</p>
      </Rise>
    </section>
  )
}

const STATS = [
  { value: 15, unit: 'seconds', text: 'The longest you can talk for one entry' },
  { value: 7, unit: 'days', text: 'Without an entry, and a balance is marked overdue' },
  { value: 1, unit: 'yes', text: 'What it takes to save. Without it, nothing is written' },
]

function Counter() {
  return (
    <section className="kirana">
      <Rise className="kirana-art">
        <Picture name="sharma-chai" alt="Sharma ji on a stool, drinking chai and looking at his phone" width={702} height={1200} sizes="(min-width: 800px) 30vw, 60vw" />
      </Rise>
      <div>
        <Rise i={1}>
          <h2>Made for the kirana counter</h2>
          <p>
            One hand has the scale, the other has the change, and three people are waiting. You can still
            talk, so that is how you keep this khata.
          </p>
        </Rise>
        <dl>
          {STATS.map((s, i) => (
            <Rise key={s.unit} i={i + 2}>
              <dt>
                <CountUp value={s.value} /> {s.unit}
              </dt>
              <dd>{s.text}</dd>
            </Rise>
          ))}
        </dl>
      </div>
    </section>
  )
}

function Last() {
  return (
    <section className="last on-red lines">
      <Snow />
      <Rise>
        <h2>Put the notebook down</h2>
        <p>Try it with a sample shop. Nothing to install.</p>
        <Link to={START} className="btn btn-white shimmer">
          Open Khata Munshi
        </Link>
      </Rise>
      <Rise i={1} className="last-art">
        <Picture name="meena" alt="" width={792} height={1200} sizes="(min-width: 800px) 26vw, 60vw" />
      </Rise>
    </section>
  )
}

export function Landing() {
  const { search } = useLocation()
  const [idle, setIdle] = useState(false)
  // The hero comes first. The rest is drawn when the browser has a free moment, unless a link points into it.
  const rest = idle || search !== ''
  useEffect(() => {
    if (rest) return
    const show = () => startTransition(() => setIdle(true))
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(show, 300)
      return () => clearTimeout(timer)
    }
    const id = requestIdleCallback(show, { timeout: 1500 })
    return () => cancelIdleCallback(id)
  }, [rest])

  return (
    <>
      <Hero />
      <div className="over">
        {rest && (
          <>
            <Story />
            <Assistant />
            <Features />
            <Day />
            <Counter />
            <Faq />
            <Last />
          </>
        )}
      </div>
    </>
  )
}
