import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform, type Variants } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { ease } from '../lib/motion'
import { Picture } from '../ui/Picture'

/** Real sentences, what the assistant answers with the sample shop, and who is talking. */
const TALKS = [
  { who: 'sharma-speaking', w: 872, said: 'Kavita ne 120 liye aur Rafiq ne 200 diye', reply: 'Kavita ne 120 rupaye liye, aur Rafiq ne 200 diye. Save kar doon?', why: 'Two entries from one sentence, in the language you spoke.' },
  { who: 'meena', w: 792, said: 'Who owes me the most?', reply: 'Gurpreet from the dhaba, with 4,480 rupees.', why: 'It knows every balance in your khata.' },
  { who: 'pinky', w: 819, said: 'Lakshmi ne gajar li', reply: 'Lakshmi ne kitne ki gajar li?', why: 'It asks only for the part you left out.' },
  { who: 'ramesh', w: 806, said: 'Iqbal gave 1000', reply: 'Iqbal owed 780 and gave 1000. Did you give 220 back?', why: 'It notices when the money does not add up.' },
  { who: 'dadaji', w: 854, said: 'Cancel what I just said', reply: 'Remove Iqbal’s last entry of 780 rupees?', why: 'It remembers what you were talking about.' },
]

/** `way` is 1 when scrolling down and -1 when scrolling up, so a talk leaves the way the page moves. */
const chat: Variants = {
  before: (way: number) => ({ opacity: 0, y: way * 36 }),
  now: { opacity: 1, y: 0, transition: { duration: 0.3, ease, delayChildren: 0.05, staggerChildren: 0.22 } },
  after: (way: number) => ({ opacity: 0, y: way * -36, transition: { duration: 0.14 } }),
}
const line: Variants = {
  before: { opacity: 0, scale: 0.9, y: 14 },
  now: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.32, ease } },
}

/** The section stays put while the page scrolls through the talks. Each has its own speaker. */
export function Assistant() {
  const box = useRef<HTMLElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [{ at, way }, setTalk] = useState({ at: 0, way: 1 })
  const { scrollYProgress: p } = useScroll({ target: box, offset: ['start start', 'end end'] })
  const { scrollYProgress: arrive } = useScroll({ target: box, offset: ['start end', 'start start'] })
  const scale = useTransform(arrive, [0.3, 1], [0.86, 1])

  const show = (next: number) => setTalk((t) => (t.at === next ? t : { at: next, way: next > t.at ? 1 : -1 }))
  useMotionValueEvent(p, 'change', (v) => show(Math.min(TALKS.length - 1, Math.max(0, Math.floor(v * TALKS.length)))))

  // On phones the sentences are a row that moves sideways. Keep the current one in view.
  useEffect(() => {
    const row = list.current
    const item = row?.children[at] as HTMLElement | undefined
    if (row && item) row.scrollTo({ left: item.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft), behavior: 'smooth' })
  }, [at])

  /** The page jumps to that talk. Nobody sees the jump, because the section does not move. */
  const go = (i: number) => {
    show(i)
    const el = box.current
    const room = el ? el.offsetHeight - window.innerHeight : 0
    if (el && room > window.innerHeight) {
      window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + ((i + 0.5) / TALKS.length) * room)
    }
  }

  const talk = TALKS[at]!
  return (
    <section id="assistant" ref={box} className="talks">
      <div className="talks-pin">
        <div className="talks-in">
          <div className="talks-head">
            <h2>An AI assistant that knows your shop</h2>
            <p>Talk to it like a munshi. Scroll, or tap a line, to see what it answers.</p>
          </div>
          <ul ref={list} className="talks-list" aria-label="Things you can say">
            {TALKS.map((t, i) => (
              <li key={t.said}>
                <button type="button" aria-pressed={i === at} onClick={() => go(i)}>
                  {i === at && <motion.span className="talks-pill" layoutId="talks-pill" transition={{ type: 'spring', stiffness: 380, damping: 34 }} />}
                  <span>{t.said}</span>
                </button>
              </li>
            ))}
          </ul>
          <motion.div className="talks-stage on-red lines" style={{ scale }}>
            {TALKS.map((t, i) => (
              <motion.div
                key={t.who} className="talks-art" aria-hidden="true" initial={false}
                animate={i === at ? { x: '0%', y: '0%', rotate: 0, opacity: 1 } : { x: i < at ? '-45%' : '45%', y: '70%', rotate: i < at ? -10 : 10, opacity: 0 }}
                transition={i === at ? { type: 'spring', stiffness: 150, damping: 18, delay: 0.08, opacity: { duration: 0.15, delay: 0.08 } } : { duration: 0.26, ease: 'easeIn' }}
              >
                <Picture name={t.who} alt="" width={t.w} height={1200} sizes="(min-width: 800px) 24vw, 45vw" eager />
              </motion.div>
            ))}
            <div className="talks-chat" aria-live="polite">
              <AnimatePresence mode="wait" initial={false} custom={way}>
                <motion.div key={at} custom={way} variants={chat} initial="before" animate="now" exit="after">
                  <motion.p className="bubble mine" variants={line}>
                    <span className="sr-only">You say: </span>
                    {talk.said}
                  </motion.p>
                  <motion.p className="bubble its" variants={line}>
                    <img src="brand/logo-symbol.svg" width="34" height="24" alt="Khata Munshi answers: " />
                    {talk.reply}
                  </motion.p>
                  <motion.p className="talks-why" variants={line}>
                    {talk.why}
                  </motion.p>
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  )
}
