import { PlusIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { ease } from '../lib/motion'

const ITEMS = [
  ['What can the AI assistant do?', 'It writes down who took what and who paid, tells you who owes you, reads out your day, and corrects or cancels the last entry. It never saves anything without your yes.'],
  ['Which languages does it understand?', 'English, Hindi, and the mix of both that people speak across a counter. It answers in the language you used. The screens are in English.'],
  ['What if it hears me wrong?', 'Nothing is saved until you say yes or tap Confirm. You can change the amount first, or cancel the last entry later.'],
  ['I know two people with the same name.', 'It asks which one you mean, using the description you gave each of them, such as “auto driver”.'],
  ['Do my customers need the app?', 'No. A reminder is an ordinary WhatsApp message that you send from your own phone.'],
  ['Do you keep my recordings?', 'Recordings are deleted after one day. The written entries stay in your khata.'],
  ['What does it cost?', 'It is free to use today.'],
] as const

export function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <section id="faq" className="faq">
      <h2>Questions shopkeepers ask</h2>
      <div>
        {ITEMS.map(([q, a], i) => (
          <div key={q} className="faq-item">
            <h3>
              <button type="button" id={`q${i}`} aria-expanded={open === i} aria-controls={`a${i}`} onClick={() => setOpen(open === i ? -1 : i)}>
                {q}
                <PlusIcon size={20} />
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div
                  id={`a${i}`} role="region" aria-labelledby={`q${i}`}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease }}
                >
                  <p>{a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </section>
  )
}
