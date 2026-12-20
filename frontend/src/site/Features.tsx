import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { useRef, type PointerEvent } from 'react'
import { Picture } from '../ui/Picture'
import { Snow } from '../ui/Snow'
import { Rise } from './Rise'

const CARDS = [
  { name: 'pinky', w: 819, title: 'Every day', text: 'Milk, bread, atta, dal. Say who took what while your hands pack the bag.' },
  { name: 'ramesh', w: 806, title: 'The winter and festive rush', text: 'Weddings, Christmas, New Year, Lohri, Sankranti. More people, more udhaar, and no free hand to write.' },
  { name: 'dadaji', w: 854, title: 'Collecting dues politely', text: 'See who owes you, and since when. The WhatsApp message is written for you, and you send it.' },
]

/** Follows the scroll both ways: the card rises in, its picture climbs up after it, and it shrinks away at the top. */
function Card({ c }: { c: (typeof CARDS)[number] }) {
  const box = useRef<HTMLLIElement>(null)
  const still = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-9, 9]), { stiffness: 180, damping: 18 })
  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [7, -7]), { stiffness: 180, damping: 18 })
  const { scrollYProgress } = useScroll({ target: box, offset: ['start end', 'end start'] })
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 26, mass: 0.4 })
  const rise = useTransform(p, [0, 0.3, 0.75, 1], [90, 0, 0, -40])
  const scale = useTransform(p, [0, 0.3, 0.75, 1], [0.88, 1, 1, 0.9])
  const opacity = useTransform(p, [0, 0.2, 0.8, 1], [0, 1, 1, 0.2])
  const art = useTransform(p, [0.12, 0.42, 0.75, 1], ['75%', '0%', '0%', '18%'])
  const tilt = (e: PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    x.set((e.clientX - r.left) / r.width - 0.5)
    y.set((e.clientY - r.top) / r.height - 0.5)
  }
  return (
    <motion.li
      ref={box} className="feature" onPointerMove={tilt}
      onPointerLeave={() => {
        x.set(0)
        y.set(0)
      }}
    >
      <motion.div className="feature-move" style={still ? undefined : { y: rise, scale, opacity }}>
        <motion.div className="feature-card glass clear" style={{ rotateX, rotateY }}>
          <h3>{c.title}</h3>
          <p>{c.text}</p>
          <div className="feature-art">
            <motion.div style={still ? undefined : { y: art }}>
              <Picture name={c.name} alt="" width={c.w} height={1200} sizes="(min-width: 800px) 22vw, 55vw" />
            </motion.div>
          </div>
        </motion.div>
      </motion.div>
    </motion.li>
  )
}

export function Features() {
  return (
    <section id="product" className="features on-red lines">
      <Snow />
      <Rise>
        <h2>For every day in a kirana shop</h2>
      </Rise>
      <ul>
        {CARDS.map((c) => (
          <Card key={c.name} c={c} />
        ))}
      </ul>
    </section>
  )
}
