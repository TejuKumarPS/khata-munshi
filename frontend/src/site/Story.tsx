import { MicrophoneIcon } from '@phosphor-icons/react'
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionStyle, type MotionValue } from 'motion/react'
import { useRef } from 'react'
import { Avatar, Money } from '../ui/parts'
import { Scarf } from '../ui/Scarf'
import { Wave } from '../ui/Wave'
import { STORE } from './start'

const SPOKEN = 'Ramesh, 200 rupees, udhaar'

const STEPS = [
  { from: -0.5, to: 0.42, title: 'Talk the way you talk', text: 'English, Hindi, or both in one sentence.' },
  { from: 0.42, to: 0.72, title: 'Check what it heard', text: 'Name, amount and new balance, read back to you.' },
  { from: 0.72, to: 1.1, title: 'Say yes', text: 'Only then does it go in the khata.' },
]

function Step({ p, step }: { p: MotionValue<number>; step: (typeof STEPS)[number] }) {
  const on = useTransform(p, [step.from - 0.05, step.from, step.to - 0.05, step.to], [0, 1, 1, 0])
  return (
    <motion.li style={{ '--on': on } as MotionStyle}>
      <motion.i aria-hidden="true" style={{ scaleY: on }} />
      <h3>{step.title}</h3>
      <p>{step.text}</p>
    </motion.li>
  )
}

/** The speak screen inside a phone, played by the scroll position. The section stays put while it runs. */
export function Story() {
  const box = useRef<HTMLElement>(null)
  const typed = useRef<HTMLSpanElement>(null)
  const { scrollYProgress: p } = useScroll({ target: box, offset: ['start start', 'end end'] })
  const { scrollYProgress: arrive } = useScroll({ target: box, offset: ['start end', 'start start'] })

  useMotionValueEvent(p, 'change', (v) => {
    const part = Math.min(1, Math.max(0, (v - 0.05) / 0.28))
    if (typed.current) typed.current.textContent = SPOKEN.slice(0, Math.round(part * SPOKEN.length))
  })

  const orb = useTransform(p, [0, 0.06, 0.34, 0.42], [1, 1.12, 1.12, 0.7])
  const ring = useTransform(p, [0.02, 0.08, 0.34, 0.4], [0, 1, 1, 0])
  const cardY = useTransform(p, [0.42, 0.54], ['110%', '0%'])
  const card = useTransform(p, [0.74, 0.8], [1, 0])
  const done = useTransform(p, [0.77, 0.83], [0, 1])
  const tick = useTransform(p, [0.8, 0.9], [0, 1])

  return (
    <section id="how" ref={box} className="story">
      <div className="story-stage">
        <motion.div className="story-wave" style={{ scaleX: arrive }} aria-hidden="true">
          <Wave mode="speaking" />
        </motion.div>
        <div className="story-text">
          <h2>Speak it, it’s saved</h2>
          <ol>
            {STEPS.map((s) => (
              <Step key={s.title} p={p} step={s} />
            ))}
          </ol>
        </div>
        <div className="phone" role="img" aria-label="Khata Munshi hears “Ramesh, 200 rupees, udhaar” and asks to confirm that you gave Ramesh ₹200">
          <div className="phone-screen on-red" aria-hidden="true">
            <strong>{STORE}</strong>
            <motion.div className="phone-orb" style={{ scale: orb }}>
              <motion.div className="rings" style={{ opacity: ring }}>
                <i />
                <i />
                <i />
              </motion.div>
              <span className="orb">
                <span className="orb-mic">
                  <MicrophoneIcon size={44} weight="fill" />
                  <Scarf size={44} />
                </span>
              </span>
            </motion.div>
            <p className="phone-said">
              <span ref={typed} />
            </p>
            <motion.div className="phone-card" style={{ y: cardY }}>
              <motion.div style={{ opacity: card }}>
                <div className="entry-card">
                  <Avatar name="Ramesh" about="bhaiya, B-block" size={40} />
                  <p>
                    <strong>Ramesh</strong>
                    <span>bhaiya, B-block</span>
                  </p>
                </div>
                <p className="big due">
                  <span>You gave</span> <Money value={200} />
                </p>
                <dl className="facts">
                  <div>
                    <dt>Will owe after this</dt>
                    <dd className="num">₹1,400</dd>
                  </div>
                </dl>
                <div className="pair">
                  <span className="btn btn-plain small">Edit</span>
                  <span className="btn btn-main small">Confirm</span>
                </div>
              </motion.div>
              <motion.div className="phone-done got" style={{ opacity: done }}>
                <svg width="72" height="72" viewBox="0 0 72 72" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                  <motion.circle cx="36" cy="36" r="33" strokeWidth="4" style={{ pathLength: tick }} />
                  <motion.path d="M22 37.5 32 47.5 51 27" strokeWidth="5" style={{ pathLength: tick }} />
                </svg>
                Saved
              </motion.div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  )
}
