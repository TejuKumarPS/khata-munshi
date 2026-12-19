import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import type { PointerEvent } from 'react'
import { ease } from '../lib/motion'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

const CARDS = [
  { name: 'pinky', w: 819, title: 'Speak to record', text: 'Say the name and the amount. Type it when the shop is too loud.' },
  { name: 'dadaji', w: 854, title: 'Know who owes you', text: 'Every balance in one list, with overdue names at the top.' },
  { name: 'ramesh', w: 806, title: 'Send reminders', text: 'A polite WhatsApp message, written for you and sent by you.' },
]

function Card({ c, i }: { c: (typeof CARDS)[number]; i: number }) {
  const still = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-9, 9]), { stiffness: 180, damping: 18 })
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [7, -7]), { stiffness: 180, damping: 18 })
  const tilt = (e: PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    x.set((e.clientX - r.left) / r.width - 0.5)
    y.set((e.clientY - r.top) / r.height - 0.5)
  }
  return (
    <motion.li
      className="feature" onPointerMove={tilt}
      onPointerLeave={() => {
        x.set(0)
        y.set(0)
      }}
      initial="down" whileInView="up" viewport={{ once: true, amount: 0.3 }}
    >
      <motion.div className="feature-card glass clear" style={{ rotateX, rotateY }}>
        <h3>{c.title}</h3>
        <p>{c.text}</p>
        <div className="feature-art">
          <motion.div
            variants={{ down: { y: '70%', opacity: 0 }, up: { y: 0, opacity: 1 } }}
            transition={{ duration: 0.9, delay: 0.1 + i * 0.06, ease }}
          >
            <Picture name={c.name} alt="" width={c.w} height={1200} sizes="(min-width: 800px) 22vw, 60vw" />
          </motion.div>
        </div>
      </motion.div>
    </motion.li>
  )
}

export function Features() {
  return (
    <section id="product" className="features on-red lines">
      <Rise>
        <h2>Three jobs, off your hands</h2>
      </Rise>
      <ul>
        {CARDS.map((c, i) => (
          <Card key={c.name} c={c} i={i} />
        ))}
      </ul>
    </section>
  )
}
