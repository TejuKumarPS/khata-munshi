import '@fontsource/kalam/latin-400.css'
import { CarrotIcon, CheckIcon } from '@phosphor-icons/react'
import {
  animate, motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform, type MotionValue,
} from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Avatar, Money } from '../ui/parts'
import { Picture } from '../ui/Picture'
import { Snow } from '../ui/Snow'
import { Wave } from '../ui/Wave'
import { STORE } from './start'

/**
 * The story, one scene per row. `at` is when a line appears, from 0 to 1 inside its scene.
 * Scene 4 starts when the scroll reaches 4.0, so every time below is "scene.part".
 */
const SCENES: { at: number; text: string; strong?: boolean }[][] = [
  [{ at: -1, text: 'He runs a small kirana shop.' }],
  [
    { at: 0.04, text: 'It’s a December evening.' },
    { at: 0.34, text: 'It’s cold, the shop is packed, and his hands are full, weighing gajar for someone’s wedding.' },
  ],
  [
    { at: 0.04, text: 'Suresh picks up his things and says, “Sharma ji, likh lena.”' },
    { at: 0.46, text: 'Write it down, I’ll pay later.' },
  ],
  [
    { at: 0.04, text: 'Sharma ji nods. He’ll write it in a minute.' },
    { at: 0.42, text: 'But five more people are waiting.' },
  ],
  [
    { at: 0.06, text: 'At ten that night, he opens his notebook.' },
    { at: 0.34, text: 'Was it 150, or 250?' },
    { at: 0.6, text: 'And which Suresh, the auto driver or the tailor?' },
  ],
  [
    { at: 0.04, text: 'He can’t remember. So he leaves it.' },
    { at: 0.42, text: 'And that money is gone.', strong: true },
  ],
  [
    { at: 0.06, text: 'His hands were never free.' },
    { at: 0.42, text: 'But his voice always was.', strong: true },
  ],
  [
    { at: 0.04, text: 'This is Khata\u00a0Munshi.', strong: true },
    { at: 0.34, text: 'Sharma ji just says it, and it’s written.' },
  ],
]
const END = SCENES.length
/** Where the arrow keys stop: just after each line has appeared, and at both ends. */
const STOPS = [0, ...SCENES.flatMap((lines, s) => lines.filter((l) => l.at >= 0).map((l) => s + l.at + 0.22)).slice(0, -1), END]

/** People at the counter, seen from behind. `x` is across the shop, and the first three come early. */
const CROWD = [
  { name: 'meena', x: 2, tall: 1, flip: true },
  { name: 'dadaji', x: 34, tall: 0.92, flip: false },
  { name: 'pinky', x: 66, tall: 0.96, flip: true },
  { name: 'ramesh', x: 18, tall: 1.08, flip: false },
  { name: 'sharma-chai', x: 52, tall: 1.1, flip: true },
]
const ASKS = [
  { text: 'Do kilo gajar!', at: 1.4 },
  { text: 'Chini hai?', at: 1.48 },
  { text: 'Jaldi, Sharma ji!', at: 1.56 },
]

type Time = MotionValue<number>

function Line({ t, from, strong, children }: { t: Time; from: number; strong?: boolean; children: ReactNode }) {
  const opacity = useTransform(t, [from, from + 0.14], [0, 1])
  const y = useTransform(t, [from, from + 0.2], [28, 0])
  return (
    <motion.p className={strong ? 'strong' : undefined} style={{ opacity, y }}>
      {children}
    </motion.p>
  )
}

function Scene({ t, s }: { t: Time; s: number }) {
  const last = s === END - 1
  const leave = [s + 0.88, s + 0.99]
  const opacity = useTransform(t, leave, [1, last ? 1 : 0])
  const y = useTransform(t, leave, [0, last ? 0 : -36])
  const seen = useTransform(t, (v) => (v >= s && (last || v < s + 1) ? 'visible' : 'hidden'))
  const button = useTransform(t, [s + 0.56, s + 0.68], [0, 1])
  return (
    <motion.div className="ts-scene" style={{ opacity, y, visibility: seen }}>
      {s === 0 && <h1>This is Sharma ji.</h1>}
      {SCENES[s]!.map((l) => (
        <Line key={l.text} t={t} from={s + l.at} strong={l.strong}>
          {l.text}
        </Line>
      ))}
      {last && (
        <motion.div style={{ opacity: button }}>
          <Link to="/" className="btn btn-white">
            See how it helps
          </Link>
        </motion.div>
      )}
    </motion.div>
  )
}

function Person({ t, i }: { t: Time; i: number }) {
  const c = CROWD[i]!
  const late = 3.42 + i * 0.07
  const early = i < 3
  const first = 1.34 + i * 0.06
  const y = useTransform(
    t,
    [first, first + 0.2, 1.96, 2.12, late, late + 0.18, 3.96, 4.14],
    ['100%', early ? '0%' : '100%', early ? '0%' : '100%', '100%', '100%', '0%', '0%', '100%'],
  )
  const shape = `url(illustrations/${c.name}-s.webp)`
  return (
    <motion.li style={{ y, left: `${c.x}%`, height: `${c.tall * 100}%`, zIndex: early ? 1 : 0 }}>
      <i style={{ maskImage: shape, WebkitMaskImage: shape, scale: c.flip ? '-1 1' : undefined }} />
    </motion.li>
  )
}

function Ask({ t, at, text }: { t: Time; at: number; text: string }) {
  const opacity = useTransform(t, [at, at + 0.08, 1.9, 1.98], [0, 1, 1, 0])
  const scale = useTransform(t, [at, at + 0.12], [0.7, 1])
  return (
    <motion.li className="bubble" style={{ opacity, scale }}>
      {text}
    </motion.li>
  )
}

function Carrot({ t, i }: { t: Time; i: number }) {
  const at = 1.36 + i * 0.05
  const opacity = useTransform(t, [at, at + 0.05], [0, 1])
  const y = useTransform(t, [at, at + 0.12], ['-260%', '0%'])
  return (
    <motion.i style={{ opacity, y }}>
      <CarrotIcon weight="fill" />
    </motion.i>
  )
}

/** The shop stays on the screen while the evening happens around it, and the scroll moves the time. */
function Live() {
  const box = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: box, offset: ['start start', 'end end'] })
  const t = useTransform(scrollYProgress, [0, 1], [0, END])
  const [talking, setTalking] = useState(false)
  useMotionValueEvent(t, 'change', (v) => setTalking(v > 6.2))

  // The arrow keys (or Page Up and Page Down, as on a slide remote) go one line at a time.
  useEffect(() => {
    let goal: number | null = null
    let run: ReturnType<typeof animate> | undefined
    const free = () => {
      run?.stop()
      goal = null
    }
    const key = (e: KeyboardEvent) => {
      const way = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key]
      const el = box.current
      if (!way || !el || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return
      const top = el.getBoundingClientRect().top + window.scrollY
      const room = el.offsetHeight - window.innerHeight
      const now = goal ?? ((window.scrollY - top) / room) * END
      const next = way > 0 ? STOPS.find((s) => s > now + 0.03) : STOPS.findLast((s) => s < now - 0.03)
      if (next === undefined || now > END + 0.02) return
      e.preventDefault()
      run?.stop()
      goal = next
      run = animate(window.scrollY, top + (next / END) * room, {
        duration: 1.1, ease: [0.45, 0, 0.25, 1], onUpdate: (v) => window.scrollTo(0, v), onComplete: () => { goal = null },
      })
    }
    window.addEventListener('keydown', key)
    window.addEventListener('wheel', free, { passive: true })
    window.addEventListener('touchstart', free, { passive: true })
    return () => {
      free()
      window.removeEventListener('keydown', key)
      window.removeEventListener('wheel', free)
      window.removeEventListener('touchstart', free)
    }
  }, [])

  const camera = useTransform(t, [0.5, 1.4, 2, 2.3, 3.2, 3.6, 4, 4.4, 6.3, 6.7], [1, 1.16, 1.16, 1.1, 1.1, 1.16, 1.16, 1.04, 1.04, 0.96])
  const town = useTransform(t, [0, END], ['0%', '-7%'])
  const nod = useTransform(t, [3.06, 3.13, 3.2, 3.27, 3.34], ['0%', '3.5%', '0%', '3.5%', '0%'])
  const atCounter = useTransform(t, [6.36, 6.44], [1, 0])
  const holding = useTransform(t, [1.3, 1.4, 1.96, 2.1, 5.9, 6, 6.36, 6.44], [0, 1, 1, 0, 0, 1, 1, 0])
  const night = useTransform(t, [3.9, 4.2, 6.38, 6.62], [0, 1, 1, 0])

  const sureshY = useTransform(t, [2, 2.24], ['100%', '0%'])
  const sureshX = useTransform(t, [2.94, 3.3], ['0%', '130%'])
  const says = useTransform(t, [2.24, 2.34, 2.9, 2.98], [0, 1, 1, 0])
  const saysSize = useTransform(t, [2.24, 2.36], [0.7, 1])

  const bookY = useTransform(t, [4.08, 4.3, 5.96, 6.14], ['170%', '0%', '0%', '170%'])
  const bookTilt = useTransform(t, [4.08, 4.32, 5.4, 5.7], [8, -3, -3, -1])
  const first = useTransform(t, [4.36, 4.46], [0, 1])
  const second = useTransform(t, [4.46, 4.56], [0, 1])
  const ink = useTransform(t, [5.4, 5.64], [1, 0.07])
  const who = useTransform(t, [4.62, 4.74, 5.08, 5.26], [0, 1, 1, 0])
  const leftX = useTransform(t, [4.62, 4.78], ['-40%', '0%'])
  const rightX = useTransform(t, [4.66, 4.82], ['40%', '0%'])

  const heroY = useTransform(t, [6.4, 6.64], ['100%', '0%'])
  const wave = useTransform(t, [6.5, 6.7], [0, 1])
  const told = useTransform(t, [7.06, 7.16], [0, 1])
  const toldSize = useTransform(t, [7.06, 7.18], [0.7, 1])
  const card = useTransform(t, [7.34, 7.46], [0, 1])
  const cardY = useTransform(t, [7.34, 7.5], [60, 0])
  const saved = useTransform(t, [7.5, 7.6], [0, 1])
  const along = useTransform(t, [0, END], [0, 1])

  return (
    <section ref={box} className="ts" id="story">
      <div className="ts-stage on-red lines">
        <div className="ts-set" aria-hidden="true">
          <motion.div className="ts-town" style={{ x: town }}>
            <Picture name="skyline" alt="" width={1600} height={429} sizes="120vw" eager />
          </motion.div>
          <motion.div className="ts-shop" style={{ scale: camera }}>
            <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 800px) 62vw, 118vw" eager first />
            <p className="sign">{STORE}</p>
            <motion.div className="ts-counter" style={{ opacity: atCounter }}>
              <motion.div style={{ y: nod }}>
                <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 15, delay: 0.25 }}>
                  <Picture name="sharma-chai" alt="" width={702} height={1200} sizes="(min-width: 800px) 28vw, 50vw" eager />
                </motion.div>
              </motion.div>
            </motion.div>
            <motion.div className="ts-hand" style={{ opacity: holding }}>
              <CarrotIcon weight="fill" />
              <CarrotIcon weight="fill" />
              <CarrotIcon weight="fill" />
            </motion.div>
            <div className="ts-scale">
              <Carrot t={t} i={0} />
              <Carrot t={t} i={1} />
              <Carrot t={t} i={2} />
            </div>
          </motion.div>
          <motion.div className="ts-night" style={{ opacity: night }} />
          <div className="ts-snow">
            <Snow />
          </div>

          <div className="ts-front">
            <ul className="ts-crowd">
              {CROWD.map((c, i) => (
                <Person key={c.name} t={t} i={i} />
              ))}
            </ul>
            <ul className="ts-asks">
              {ASKS.map((a) => (
                <Ask key={a.text} t={t} {...a} />
              ))}
            </ul>

            <motion.div className="ts-suresh" style={{ y: sureshY, x: sureshX }}>
              <motion.p className="bubble" style={{ opacity: says, scale: saysSize }}>
                Sharma ji, likh lena.
              </motion.p>
              <Picture name="ramesh" alt="" width={806} height={1200} sizes="(min-width: 800px) 40vw, 70vw" eager />
            </motion.div>

            <motion.div className="ts-book" style={{ y: bookY, rotate: bookTilt }}>
              <div className="ts-page">
                <p className="ts-title">Udhaar</p>
                <p>
                  <span>Kavita</span> <span>120</span>
                </p>
                <p>
                  <span>Rafiq</span> <span>200</span>
                </p>
                <motion.p style={{ opacity: ink }}>
                  <span>Suresh</span>
                  <span>
                    <motion.b style={{ opacity: first }}>150?</motion.b> <motion.b style={{ opacity: second }}>250?</motion.b>
                  </span>
                </motion.p>
              </div>
              <motion.p className="ts-who left" style={{ opacity: who, x: leftX }}>
                <Avatar name="Suresh" about="auto driver" size={40} />
                <span>
                  <strong>Suresh</strong> auto driver
                </span>
              </motion.p>
              <motion.p className="ts-who right" style={{ opacity: who, x: rightX }}>
                <Avatar name="Suresh" about="tailor" size={40} />
                <span>
                  <strong>Suresh</strong> tailor
                </span>
              </motion.p>
            </motion.div>

            <motion.div className="ts-wave" style={{ opacity: wave }}>
              {talking && <Wave mode="speaking" />}
            </motion.div>
            <motion.div className="ts-hero" style={{ y: heroY }}>
              <Picture name="sharma-speaking" alt="" width={872} height={1200} sizes="(min-width: 800px) 42vw, 80vw" eager />
            </motion.div>
            <motion.p className="bubble mine ts-told" style={{ opacity: told, scale: toldSize }}>
              Suresh auto wala, 150 udhaar
            </motion.p>
            <motion.div className="ts-entry" style={{ opacity: card, y: cardY }}>
              <p className="ts-entry-who">
                <Avatar name="Suresh" about="auto driver" size={44} />
                <span>
                  <strong>Suresh</strong> auto driver
                </span>
              </p>
              <p className="ts-entry-sum">
                You gave <Money value={150} />
              </p>
              <motion.p className="ts-entry-ok" style={{ opacity: saved }}>
                <CheckIcon size={20} weight="bold" /> Written in the khata
              </motion.p>
            </motion.div>
          </div>
        </div>

        <div className="ts-text">
          {SCENES.map((_, s) => (
            <Scene key={s} t={t} s={s} />
          ))}
        </div>
        <motion.i className="ts-along" style={{ scaleX: along }} aria-hidden="true" />
      </div>
    </section>
  )
}

/** For people who ask for less motion: the same words, as a page to read. */
function Still() {
  return (
    <section className="ts-still on-red lines" id="story">
      <div>
        <h1>This is Sharma ji.</h1>
        {SCENES.map((lines, s) => (
          <p key={s}>{lines.map((l) => l.text).join(' ')}</p>
        ))}
        <Link to="/" className="btn btn-white">
          See how it helps
        </Link>
      </div>
      <Picture name="sharma-speaking" alt="Sharma ji speaking to his phone" width={872} height={1200} sizes="(min-width: 800px) 40vw, 80vw" eager />
    </section>
  )
}

export function Tale() {
  return useReducedMotion() ? <Still /> : <Live />
}
