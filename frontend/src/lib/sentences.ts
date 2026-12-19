import { rupees } from './format'
import type { Action, CustomerRef, TargetEntry } from './types'

/**
 * Everything the app says about an entry, in English, built from the fields the API returns.
 * The API's own `readback_text` may be in Hindi, so it is only used when a field is missing.
 */
const plain = (n: number) => `${n.toLocaleString('en-IN')} rupees`
const who = (c: { name: string; description: string }) =>
  c.description ? `${c.name}, ${c.description}` : c.name

interface Said {
  action: Action
  customer: Pick<CustomerRef, 'name' | 'description'>
  amount: number | null
  target: TargetEntry | null
}

export function readback({ action, customer, amount, target }: Said): string {
  const was = target ? plain(target.amount) : ''
  switch (action) {
    case 'credit':
      return `${who(customer)}. ${plain(amount ?? 0)} on credit. Is that right?`
    case 'payment':
      return `${who(customer)}. Paid back ${plain(amount ?? 0)}. Is that right?`
    case 'change_amount':
      return `Change the last entry for ${who(customer)} from ${was} to ${plain(amount ?? 0)}?`
    case 'cancel_last':
      return `Cancel the last entry of ${was} for ${who(customer)}?`
  }
}

export const whichOne = (name: string, abouts: string[]) =>
  `Which ${name}? ${abouts.filter(Boolean).join(', or ')}?`

export const newCustomer = (name: string, action: 'credit' | 'payment', amount: number) =>
  `New customer ${name}. ${plain(amount)} ${action === 'credit' ? 'on credit' : 'paid back'}. Shall I add it?`

export function owes(customer: Pick<CustomerRef, 'name' | 'description'>, balance: number): string {
  if (balance > 0) return `${who(customer)}, owes ${plain(balance)} in total.`
  if (balance < 0) return `${who(customer)}, has paid ${plain(-balance)} in advance.`
  return `${who(customer)}, owes nothing.`
}

export const unclear = 'Sorry, I didn’t catch that. Please say it again.'

export const reminder = (name: string, balance: number, shop: string) =>
  `Hello ${name} ji, this is ${shop}. ${rupees(balance)} is pending on your khata. Please pay when it is convenient. Thank you.`

export const whatsapp = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`

export const daySummary = (given: number, collected: number, due: number) =>
  `Today you gave ${plain(given)} on credit and collected ${plain(collected)}. In total, ${plain(due)} is still to come.`
