const IST = 'Asia/Kolkata'
const DAY = 86_400_000

export const SHOP = 'Sharma General Store'

/** The largest amount one entry can have. The backend has the same limit. */
export const MAX_AMOUNT = 999_999

export const rupees = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN')}`

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: IST })
const shortDay = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric', month: 'short' })
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true })
const longDay = new Intl.DateTimeFormat('en-IN', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long' })

/** The Indian calendar day, for example 2026-12-19. */
export const dayOf = (when: string | number | Date) => dayKey.format(new Date(when))
export const timeOf = (ts: string) => clock.format(new Date(ts)).toLowerCase()
export const fullDay = (when: string | number | Date) => longDay.format(new Date(when))

export function dayLabel(ts: string): string {
  const day = dayOf(ts)
  if (day === dayOf(Date.now())) return 'Today'
  if (day === dayOf(Date.now() - DAY)) return 'Yesterday'
  return shortDay.format(new Date(ts))
}

export const days = (n: number) => (n === 1 ? '1 day' : `${n} days`)
export const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)
export const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)
