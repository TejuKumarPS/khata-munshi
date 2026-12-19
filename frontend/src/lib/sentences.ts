import { rupees } from './format'
import type { Action, CustomerRef, TargetEntry } from './types'

/**
 * Everything the app says about an entry, in English, built from the fields the API returns. It
 * should sound like a friendly helper in the shop: short, under about 15 words. Numbers stay as plain
 * digits, so the voice reads them in English. backend/voice/decide.py says the same things.
 */
const plain = (n: number) => `${n} ${n === 1 ? 'rupee' : 'rupees'}`

type Person = Pick<CustomerRef, 'name' | 'description'>
/** The description is only there when the name alone is not enough. See `spokenAs`. */
const who = (c: Person) => (c.description ? `${c.name}, ${c.description},` : c.name)

/** Drops the description, unless someone else in the shop has the same name. */
export function spokenAs<T extends Person>(customer: T, everyone: { name: string }[]): T {
  const same = (c: { name: string }) => c.name.trim().toLowerCase() === customer.name.trim().toLowerCase()
  return everyone.filter(same).length > 1 ? customer : { ...customer, description: '' }
}

interface Said {
  action: Action
  customer: Person
  amount: number | null
  target: TargetEntry | null
  note?: string
}

export function readback({ action, customer, amount, target, note = '' }: Said): string {
  const { name, description } = customer
  const now = plain(amount ?? 0)
  const was = target?.amount ?? 0
  switch (action) {
    case 'credit': {
      // A long note would make the sentence hard to follow.
      const of = note && note.split(/\s+/).length <= 3 ? ` of ${note}` : ''
      return `Got it. ${who(customer)} took ${now}${of} on credit. Shall I save it?`
    }
    case 'payment':
      return `Okay, ${who(customer)} paid back ${now}. Save it?`
    case 'change_amount':
      return description
        ? `${name}, ${description}: change the last entry from ${was} to ${now}?`
        : `Change ${name}'s last entry from ${was} to ${now}?`
    case 'cancel_last':
      return description
        ? `${name}, ${description}: remove the last entry of ${plain(was)}?`
        : `Remove ${name}'s last entry of ${plain(was)}?`
  }
}

const PLACE = /\b(block|floor|building|flat|gali|road|colony|nagar|ghar|shop|dukaan|dukan)\b/i
const WALA = /\s+(wala|wali|wale|waala|waali)$/i

/** The shortest way to point at someone: "the dairy one", "the one from B-block". */
function hint(about: string): string {
  const parts = about.split(',').map((p) => p.trim()).filter(Boolean)
  const place = parts.find((p) => PLACE.test(p))
  if (place) return `the one from ${place}`
  const work = parts.find((p) => WALA.test(p))
  return work ? `the ${work.replace(WALA, '')} one` : `the ${parts.at(-1) ?? 'other one'}`
}

export function whichOne(name: string, abouts: string[]): string {
  const known = abouts.filter(Boolean)
  const hints = known.map(hint)
  const said = new Set(hints).size < hints.length ? known : hints
  return said.length ? `Which ${name}: ${said.join(', or ')}?` : `Which ${name}?`
}

export const newCustomer = (name: string, action: 'credit' | 'payment', amount: number) =>
  `${name}'s new here. Add them with ${plain(amount)} ${action === 'credit' ? 'on credit' : 'paid back'}?`

export const askPhone = (name: string) => `${name}'s new here. Want to add their number?`

export const already = (name: string) => `${name}'s already in your khata.`

/** The number typed for a new customer turned out to be someone else's. */
export const saveToOwner = (name: string, amount: number) =>
  `This number's already saved for ${name}. Add ${plain(amount)} to ${name}'s khata?`

export const savedNow = (customer: Person, balance: number) =>
  balance > 0 ? `Done. ${who(customer)} owes ${plain(balance)} now.`
  : balance < 0 ? `Done. ${who(customer)} has paid ${plain(-balance)} in advance.`
  : `Done. ${settled(customer)}`

const settled = (c: Person) => (c.description ? `${who(c)} is all settled.` : `${c.name}'s all settled.`)

export function owes(customer: Person, balance: number): string {
  if (balance > 0) return `${who(customer)} owes ${plain(balance)} in total.`
  if (balance < 0) return `${who(customer)} has paid ${plain(-balance)} in advance.`
  return settled(customer)
}

export const unclear = 'Sorry, I missed that. Could you say it once more?'

export const reminder = (name: string, balance: number, shop: string) =>
  `Hello ${name} ji, this is ${shop}. ${rupees(balance)} is pending on your khata. Please pay when it is convenient. Thank you.`

/** Opens that person's chat when the number is known. Without one, WhatsApp asks whom to send it to. */
export const whatsapp = (message: string, phone?: string | null) =>
  `https://wa.me/${(phone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(message)}`

export const daySummary = (given: number, collected: number, due: number) =>
  `Today you gave ${plain(given)} on credit and got back ${plain(collected)}. ${plain(due)} ${due === 1 ? 'is' : 'are'} still to come.`
