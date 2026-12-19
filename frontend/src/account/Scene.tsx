import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { useEffect } from 'react'
import { ease } from '../lib/motion'
import { Picture } from '../ui/Picture'

/** The cut-outs that can walk up to the shop, with their picture widths. */
const PEOPLE = { ramesh: 806, meena: 792, pinky: 819, dadaji: 854 } as const

export interface Visitor {
  who: keyof typeof PEOPLE
  says: string
}

/** The shop beside the form. A different person walks up at each step, and the board shows the shop name as it is typed. */
export function Scene({ visitor, sign, leaving }: { visitor: Visitor; sign: string; leaving: boolean }) {
  const still = useReducedMotion()
  const raw = useMotionValue(0)
  const x = useSpring(raw, { stiffness: 60, damping: 18 })
  const far = useTransform(x, (v) => v * -6)
  const mid = useTransform(x, (v) => v * -12)
  const near = useTransform(x, (v) => v * -22)

  useEffect(() => {
    if (still) return
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') raw.set((e.clientX / window.innerWidth) * 2 - 1)
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [raw, still])

  const name = sign.trim() || 'Khata Munshi'
  return (
    <motion.div
      className="door-scene" aria-hidden="true" initial={false}
      animate={leaving && !still ? { scale: 1.35, opacity: 0 } : { scale: 1, opacity: 1 }}
      transition={{ duration: 0.55, ease: [0.5, 0, 0.8, 0.4] }}
    >
      <motion.div className="door-sky" style={{ x: far }}>
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease }}>
          <Picture name="skyline" alt="" width={1600} height={429} sizes="(min-width: 900px) 70vw, 150vw" eager />
        </motion.div>
      </motion.div>
      <motion.div className="door-store" style={{ x: mid }}>
        <motion.div
          initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 170, damping: 16, delay: 0.08, opacity: { duration: 0.3 } }}
        >
          <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 900px) 50vw, 76vw" eager first />
          <p className="door-sign">
            {/* Long names get smaller letters, so every name fits the board. */}
            <motion.span
              key={name} style={{ fontSize: `min(17cqi, ${Math.round(165 / name.length)}cqi)` }}
              initial={{ scale: 0.94 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}
            >
              {name}
            </motion.span>
          </p>
          <div className="door-counter">
            <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 15, delay: 0.4 }}>
              <div className="door-breathe">
                <Picture name="sharma-speaking" alt="" width={872} height={1200} sizes="(min-width: 900px) 22vw, 36vw" eager />
              </div>
            </motion.div>
          </div>
        </motion.div>
      </motion.div>
      <motion.div className="door-visitor" style={{ x: near }}>
        <AnimatePresence>
          <motion.div
            key={visitor.who} className="door-person"
            initial={{ x: '85%', opacity: 0 }}
            animate={{ x: 0, opacity: 1, y: [0, -12, 0, -9, 0, -5, 0], rotate: [0, 2.5, 0, -2.5, 0, 1, 0] }}
            exit={{ x: '85%', opacity: 0, transition: { duration: 0.3, ease: [0.5, 0, 0.8, 0.4] } }}
            transition={{ duration: 0.9, ease: 'easeOut', delay: 0.15, opacity: { duration: 0.25, delay: 0.15 } }}
          >
            <div className="door-breathe late">
              <Picture name={visitor.who} alt="" width={PEOPLE[visitor.who]} height={1200} sizes="(min-width: 900px) 24vw, 40vw" eager />
            </div>
          </motion.div>
        </AnimatePresence>
        <AnimatePresence mode="wait">
          <motion.p
            key={visitor.says} className="door-says"
            initial={{ opacity: 0, scale: 0.6, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 380, damping: 20, delay: 0.7 } }}
            exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.12 } }}
          >
            {visitor.says}
          </motion.p>
        </AnimatePresence>
      </motion.div>
    </motion.div>
  )
}
