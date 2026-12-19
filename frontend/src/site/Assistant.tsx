import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { ease } from '../lib/motion'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

/** Real sentences, and what the assistant answers with the sample shop. */
const TALKS = [
  { said: 'Kiran ne 100 liya aur 50 diye', reply: 'Kiran ne 100 rupaye liye, aur 50 diye. Save kar doon?', why: 'Two entries from one sentence, in the language you spoke.' },
  { said: 'Who owes me the most?', reply: 'Ramesh from B-block, with 1200 rupees.', why: 'It knows every balance in your khata.' },
  { said: 'Sunita took some rice', reply: 'How much did Sunita take?', why: 'It asks only for the part you left out.' },
  { said: 'Ramesh dairy wale gave 1000', reply: 'Ramesh owed 950 and gave 1000. Did you give 50 back?', why: 'It notices when the money does not add up.' },
  { said: 'Cancel what I just said', reply: 'Remove Ramesh’s last entry of 950 rupees?', why: 'It remembers what you were talking about.' },
]

export function Assistant() {
  const [at, setAt] = useState(0)
  const talk = TALKS[at]!
  return (
    <section id="assistant" className="talks">
      <Rise className="talks-head">
        <h2>An AI assistant that knows your shop</h2>
        <p>Talk to it the way you would talk to a munshi. Pick a line to see what it answers.</p>
      </Rise>
      <ul className="talks-list" aria-label="Things you can say">
        {TALKS.map((t, i) => (
          <li key={t.said}>
            <button type="button" aria-pressed={i === at} onClick={() => setAt(i)}>
              {t.said}
            </button>
          </li>
        ))}
      </ul>
      <Rise className="talks-stage on-red lines" i={1}>
        <div className="talks-art">
          <Picture name="sharma-speaking" alt="Sharma ji talking to his phone" width={872} height={1200} sizes="(min-width: 800px) 24vw, 45vw" />
        </div>
        <div className="talks-chat" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={at} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
              <motion.p
                className="bubble mine" initial={{ opacity: 0, scale: 0.9, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.3, ease }}
              >
                <span className="sr-only">You say: </span>
                {talk.said}
              </motion.p>
              <motion.p
                className="bubble its" initial={{ opacity: 0, scale: 0.9, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.35, ease }}
              >
                <img src="brand/logo-symbol.svg" width="34" height="24" alt="Khata Munshi answers: " />
                {talk.reply}
              </motion.p>
              <motion.p className="talks-why" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: 0.6 }}>
                {talk.why}
              </motion.p>
            </motion.div>
          </AnimatePresence>
        </div>
      </Rise>
    </section>
  )
}
