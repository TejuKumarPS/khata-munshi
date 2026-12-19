import type { Lang } from './lang'
import type { Action, CustomerRef, EntryType, ExtraEntry, TargetEntry } from './types'

/** What will be written once the shopkeeper says yes. */
export interface Draft {
  action: Action
  customer: CustomerRef
  amount: number | null
  note: string
  transcript: string
  target: TargetEntry | null
  balanceAfter: number | null
  /** Other entries from the same sentence. They are saved together. */
  more: ExtraEntry[]
  /** The same for every try, so nothing is written twice. */
  requestId: string
  lang: Lang
  text: string
  /** Something the shopkeeper should know before saying yes. */
  notice?: string
  /** Customers whose extra money is kept for next time, so it is not asked again. */
  kept?: string[]
}

/** Someone gave more than they owed. */
export interface Over {
  customer: CustomerRef
  due: number
  gave: number
  extra: number
  /** Which entry of the draft it is: 0 is the first, 1 is `more[0]`. */
  at: number
}

export const signed = (action: Action, amount: number) => (action === 'payment' ? -amount : amount)

/** Every entry in a draft, each with its customer. */
export const linesOf = (d: Pick<Draft, 'action' | 'customer' | 'amount' | 'note' | 'more'>) => [
  { action: d.action as EntryType, customer: d.customer, amount: d.amount ?? 0, note: d.note },
  ...d.more.map((m) => ({ ...m, customer: m.customer ?? d.customer })),
]

/** The first customer in a draft who gave more than they owed, and by how much. */
export function overpaid(d: Draft): Over | null {
  // "50 advance" already says what to do with it.
  if (/\badvan[cs]e?\b|एडवांस|अडवांस/i.test(d.transcript)) return null
  const after = (id: string) => {
    const own = [...d.more].reverse().find((m) => m.customer?.id === id && m.balance_after != null)
    return own?.balance_after ?? (id === d.customer.id ? d.balanceAfter : null)
  }
  for (const [at, { action, customer, amount }] of linesOf(d).entries()) {
    const left = after(customer.id)
    if (action !== 'payment' || left === null || left >= 0 || d.kept?.includes(customer.id)) continue
    // Someone who already had credit has given all of it extra, and no more than that.
    const extra = Math.min(amount, -left)
    return { customer, gave: amount, extra, due: amount - extra, at }
  }
  return null
}

/** The draft without the money that was handed back. Null when nothing is left to write down. */
export function withoutExtra(d: Draft, over: Over): Draft | null {
  /** With one customer, the first entry carries the balance after all of them. */
  const shared = d.more.every((m) => !m.customer)
  const lines = linesOf(d).map((line, i) => {
    const after = shared || !i ? d.balanceAfter : d.more[i - 1]!.balance_after
    const moves = line.customer.id === over.customer.id && (shared || i >= over.at)
    return {
      action: line.action, customer: line.customer, note: line.note, amount: i === over.at ? over.due : line.amount,
      balance_after: after != null && moves ? after + over.extra : after,
    }
  }).filter((line) => line.amount > 0)
  const [first, ...more] = lines
  if (!first) return null
  return {
    ...d, action: first.action, customer: first.customer, amount: first.amount, note: first.note,
    balanceAfter: first.balance_after ?? null,
    more: shared ? more.map(({ action, amount, note }) => ({ action, amount, note })) : more,
  }
}

/** An entry in a few words, for the assistant's memory. */
export function inWords(d: Draft): string {
  const at = (c: CustomerRef) => `${c.name} [${c.id}]`
  if (d.action === 'cancel_last') return `cancel the ${d.target?.type ?? 'entry'} of ${d.target?.amount ?? ''} for ${at(d.customer)}`
  if (d.action === 'change_amount') return `change the entry of ${d.target?.amount ?? ''} to ${d.amount} for ${at(d.customer)}`
  return linesOf(d).map((l) => `${l.action} ${l.amount}${l.note ? ` (${l.note})` : ''} for ${at(l.customer)}`).join('; ')
}
