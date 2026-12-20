import { BellSimpleIcon, CheckIcon, CurrencyInrIcon, MicrophoneIcon } from '@phosphor-icons/react'
import {
  motion, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue,
} from 'motion/react'
import { createContext, use, useRef, type PointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ease } from '../lib/motion'
import { Picture } from '../ui/Picture'
import { Snow } from '../ui/Snow'
import { Wave } from '../ui/Wave'
import { START, STORE } from './start'

interface Scene {
  /** Where the cursor is, from -1 to 1 on each axis. */
  x: MotionValue<number>
  y: MotionValue<number>
  /** How far the hero has been scrolled past, from 0 to 1. */
  past: MotionValue<number>
}
const SceneContext = createContext<Scene | null>(null)

interface LayerProps {
  /** How many pixels it shifts with the cursor. Nearer things move more. */
  depth: number
  /** When it pops up, in seconds. */
  at: number
  className: string
  pop?: 'rise' | 'spring' | 'scale'
  children: ReactNode
}

/** One sheet of the pop-up book. */
function Layer({ depth, at, className, pop = 'rise', children }: LayerProps) {
  const scene = use(SceneContext)
  if (!scene) throw new Error('Layer needs a scene')
  const x = useTransform(scene.x, (v) => -v * depth)
  // Near layers lift faster on scroll, so the scene opens up in depth.
  const y = useTransform(() => -scene.y.get() * depth * 0.5 - scene.past.get() * depth * 5)
  return (
    <motion.div className={`layer ${className}`} style={{ x, y }}>
      <motion.div
        initial={pop === 'scale' ? { opacity: 0, scale: 0.85 } : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={
          pop === 'spring'
            ? { type: 'spring', stiffness: 170, damping: 15, delay: at, opacity: { duration: 0.3, delay: at } }
            : { duration: 0.8, delay: at, ease }
        }
      >
        {children}
      </motion.div>
    </motion.div>
  )
}

const STICKERS = [
  { Icon: CurrencyInrIcon, name: 'rupee' },
  { Icon: BellSimpleIcon, name: 'bell' },
  { Icon: CheckIcon, name: 'tick' },
  { Icon: MicrophoneIcon, name: 'mic' },
]

export function Hero() {
  const box = useRef<HTMLElement>(null)
  const still = useReducedMotion()
  const seen = useInView(box, { amount: 0.05 })
  const rawX = useMotionValue(0)
  const rawY = useMotionValue(0)
  const x = useSpring(rawX, { stiffness: 60, damping: 18 })
  const y = useSpring(rawY, { stiffness: 60, damping: 18 })
  const { scrollY } = useScroll()
  const past = useTransform(scrollY, (v) => (still ? 0 : Math.min(1, v / window.innerHeight)))
  const scale = useTransform(past, [0, 1], [1, 0.92])
  const fade = useTransform(past, [0, 0.6], [1, 0])
  const textY = useTransform(past, [0, 1], [0, -120])
  const glowX = useTransform(x, (v) => `${v * 50}vw`)
  const glowY = useTransform(y, (v) => `${v * 50}vh`)

  const move = (e: PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return
    rawX.set((e.clientX / window.innerWidth) * 2 - 1)
    rawY.set((e.clientY / window.innerHeight) * 2 - 1)
  }

  return (
    <section ref={box} className={`hero on-red lines${seen ? '' : ' away'}`} onPointerMove={move}>
      <Snow />
      <motion.div className="spotlight" aria-hidden="true" style={{ x: glowX, y: glowY }} />
      <motion.div className="hero-text" style={{ opacity: fade, y: textY }}>
        <h1>
          Your udhaar book, kept by <em>voice.</em>
        </h1>
        <p>
          Every day at the counter, and most of all in the winter rush, when hands are cold, the shop is full and
          everyone says likh lena.
        </p>
        <div className="hero-do">
          <Link to={START} className="btn btn-white">
            Start free
          </Link>
          <Link to="/?s=how" className="btn btn-glass glass clear">
            See how it works
          </Link>
        </div>
      </motion.div>

      <SceneContext value={{ x, y, past }}>
        <motion.div className="scene" style={{ scale }} aria-hidden="true">
          <Layer depth={4} at={0} className="skyline">
            <Picture name="skyline" alt="" width={1600} height={429} sizes="100vw" eager />
          </Layer>
          <Layer depth={8} at={0.12} className="street">
            <Picture name="street" alt="" width={1600} height={548} sizes="(min-width: 800px) 80vw, 180vw" eager />
          </Layer>
          <Layer depth={14} at={0.24} className="store" pop="spring">
            <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 800px) 52vw, 108vw" eager first />
            <p className="sign">{STORE}</p>
            <div className="counter">
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                transition={{ type: 'spring', stiffness: 120, damping: 15, delay: 0.55 }}
              >
                <Picture name="sharma-speaking" alt="" width={872} height={1200} sizes="(min-width: 800px) 22vw, 45vw" eager />
              </motion.div>
            </div>
            <motion.div className="shop-wave glass light clear" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1, duration: 0.5 }}>
              <Wave mode="speaking" />
            </motion.div>
          </Layer>
          <Layer depth={18} at={0.4} className="sacks" pop="scale">
            <Picture name="sacks" alt="" width={1600} height={590} sizes="(min-width: 800px) 26vw, 50vw" eager />
          </Layer>
          <Layer depth={22} at={0.46} className="crates" pop="scale">
            <Picture name="crates" alt="" width={550} height={389} sizes="200px" eager />
          </Layer>
          <Layer depth={22} at={0.5} className="can" pop="scale">
            <Picture name="milk-can" alt="" width={238} height={381} sizes="100px" eager />
          </Layer>
          {STICKERS.map(({ Icon, name }, i) => (
            <Layer key={name} depth={30} at={0.9 + i * 0.08} className={`sticker ${name}`} pop="scale">
              <span className="glass clear">
                <Icon size={28} weight="bold" />
              </span>
            </Layer>
          ))}
        </motion.div>
      </SceneContext>
    </section>
  )
}
