import { BackspaceIcon } from '@phosphor-icons/react'
import { animate, motion, useInView, useReducedMotion } from 'motion/react'
import { useEffect, useRef, type ReactNode } from 'react'
import { rupees } from '../lib/format'
import { ease } from '../lib/motion'

export function Money({ value, className = '' }: { value: number; className?: string }) {
  return <span className={`num ${className}`}>{rupees(value)}</span>
}

const asText = (n: number) => n.toLocaleString('en-IN')

/** Counts up once when it comes into view, then counts on from there when the value changes. */
/** Counts up to a number. `from` is where it starts when it first appears. */
export function CountUp({ value, from = 0, format = asText }: { value: number; from?: number; format?: (n: number) => string }) {
  const el = useRef<HTMLSpanElement>(null)
  const shown = useRef(from)
  const inView = useInView(el, { once: true, amount: 0.6 })
  const still = useReducedMotion()
  useEffect(() => {
    const node = el.current
    if (!node || !inView) return
    const run = animate(shown.current, value, {
      duration: still ? 0 : 0.9,
      ease,
      onUpdate: (v) => {
        shown.current = v
        node.textContent = format(Math.round(v))
      },
    })
    return () => run.stop()
  }, [value, inView, still, format])
  const first = useRef(format(from))
  return (
    <>
      <span ref={el} className="num" aria-hidden="true">
        {first.current}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  )
}

const TINTS = [
  ['#fbe3e4', '#8c1620'],
  ['#dff1e7', '#0d6139'],
  ['#dceef0', '#135862'],
  ['#efe4f2', '#63306f'],
  ['#f7e3d9', '#86401f'],
  ['#e8e8e6', '#454545'],
] as const

/** The colour comes from the name and description, so two people called Ramesh look different. */
export function Avatar({ name, about = '', size = 40 }: { name: string; about?: string; size?: number }) {
  let sum = 7
  for (const ch of name + about) sum = (sum * 31 + ch.charCodeAt(0)) % 9973
  const [back, ink] = TINTS[sum % TINTS.length] ?? TINTS[0]
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, background: back, color: ink, fontSize: size * 0.4 }}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/** A check mark that draws itself. */
export function Check({ size = 72 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" fill="none" aria-hidden="true" className="check">
      <motion.circle
        cx="36" cy="36" r="33" stroke="currentColor" strokeWidth="4" strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.45, ease }}
      />
      <motion.path
        d="M22 37.5 32 47.5 51 27" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.35, delay: 0.3, ease }}
      />
    </svg>
  )
}

export function Problem({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div className="blank" role="alert">
      <p>{children}</p>
      <button type="button" className="btn btn-main small" onClick={onRetry}>
        Retry
      </button>
    </div>
  )
}

export function RowBones({ rows }: { rows: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row-bones">
          <span className="bone" style={{ width: 40, height: 40, borderRadius: '50%' }} />
          <span>
            <span className="bone" style={{ width: `${62 - (i % 3) * 12}%`, height: 14 }} />
            <span className="bone" style={{ width: `${44 - (i % 2) * 8}%`, height: 11 }} />
          </span>
          <span className="bone" style={{ width: 56, height: 14 }} />
        </div>
      ))}
    </div>
  )
}

const MAX_AMOUNT = 999_999
const PAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'] as const

/** The amount as a text field (for keyboards) with a number pad under it (for thumbs). */
export function AmountPad({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const put = (raw: string) => {
    const n = Number(raw.replace(/\D/g, '') || 0)
    if (n <= MAX_AMOUNT) onChange(n)
  }
  const text = String(value || '')
  return (
    <div className="amount">
      <label>
        <span className="sr-only">Amount in rupees</span>
        <span aria-hidden="true">₹</span>
        <input
          name="amount"
          inputMode="none"
          autoComplete="off"
          placeholder="0"
          className="num"
          value={value ? asText(value) : ''}
          style={{ width: `${Math.max(1, asText(value).length) * 0.68}em` }}
          onChange={(e) => put(e.target.value)}
        />
      </label>
      <div className="pad">
        {PAD.map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === 'del' ? 'Delete last digit' : undefined}
            onClick={() => put(k === 'del' ? text.slice(0, -1) : text + k)}
          >
            {k === 'del' ? <BackspaceIcon size={24} /> : k}
          </button>
        ))}
      </div>
    </div>
  )
}
