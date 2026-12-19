import { motion, useAnimate, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ease } from '../lib/motion'
import { Scene, type Visitor } from './Scene'
import '../styles/account.css'

interface Props {
  title: string
  text?: ReactNode
  visitor: Visitor
  /** The name on the shop's board. */
  sign?: string
  /** Shown above the title, such as the Log in and Register tabs. */
  top?: ReactNode
  /** Counts failed tries. Each new one shakes the card. */
  fails?: number
  /** True while the app opens: the picture moves into the shop. */
  leaving?: boolean
  children: ReactNode
}

/** The page around every login step: the shop, with one white card in front of it. */
export function Frame({ title, text, visitor, sign = '', top, fails = 0, leaving = false, children }: Props) {
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | 'auto'>('auto')
  const [card, animate] = useAnimate<HTMLDivElement>()
  const still = useReducedMotion()

  // Steps have different lengths, so the card grows and shrinks to fit instead of jumping.
  useEffect(() => {
    const el = inner.current
    if (!el) return
    const watch = new ResizeObserver(() => setHeight(el.offsetHeight))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (fails && !still) void animate(card.current, { x: [0, -10, 8, -5, 3, 0] }, { duration: 0.4 })
  }, [fails, still, animate, card])

  return (
    <main className="door on-red lines">
      <Link to="/" className="door-logo">
        <img src="favicon.svg" width="36" height="36" alt="" /> Khata Munshi
      </Link>
      <Scene visitor={visitor} sign={sign} leaving={leaving} />
      <div className="door-side">
        <motion.div
          initial={{ opacity: 0, y: 48 }}
          animate={leaving ? { opacity: 0, y: 24 } : { opacity: 1, y: 0 }}
          transition={{ duration: leaving ? 0.3 : 0.6, delay: leaving ? 0 : 0.1, ease }}
        >
          <div ref={card} className="door-card">
            <motion.div className="door-fit" initial={false} animate={{ height }} transition={{ duration: 0.35, ease }}>
              <div ref={inner} className="door-inner">
                {top}
                <h1>{title}</h1>
                {text && <p className="soft">{text}</p>}
                {children}
              </div>
            </motion.div>
          </div>
        </motion.div>
      </div>
    </main>
  )
}
