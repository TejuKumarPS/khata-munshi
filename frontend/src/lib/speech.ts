import type { Lang } from './lang'
import * as english from './sentences'
import type { Action, CustomerRef, EntryType, TargetEntry } from './types'

/**
 * What the app says by itself, in the language the shopkeeper spoke. It is used whenever the AI's own
 * sentence is missing or does not match the card, and after an edit.
 */
type Person = Pick<CustomerRef, 'name' | 'description'>
type Line = { action: EntryType; customer: Person; amount: number; note?: string }

export interface Speech {
  readback(x: { action: Action; customer: Person; amount: number | null; target: TargetEntry | null; note?: string }): string
  readbackAll(lines: Line[]): string
  whichOne(name: string, abouts: string[]): string
  newCustomer(name: string, entries: { action: Action; amount: number }[]): string
  askPhone(name: string): string
  already(name: string): string
  saveToOwner(name: string, amount: number): string
  savedNow(customer: Person, balance: number): string
  allSaved: string
  owes(customer: Person, balance: number): string
  unclear: string
  /** Paid more than was due. */
  advance(customer: Person, due: number, extra: number): string
}

const who = (c: Person) => (c.description ? `${c.name}, ${c.description},` : c.name)
const short = (note = '') => (note && note.split(/\s+/).length <= 3 ? note : '')

function hindi(letters: 'hi' | 'hinglish'): Speech {
  /** The same sentence in Hindi letters and in English letters. */
  const t = (hi: string, hinglish: string) => (letters === 'hi' ? hi : hinglish)
  const save = t('सेव कर दूँ?', 'Save kar doon?')
  const rs = (n: number) => t(`${n} रुपये`, `${n} rupaye`)
  const did = ({ action, amount, note }: Line) =>
    action === 'payment' ? t(`${rs(amount)} वापस दिए`, `${rs(amount)} wapas diye`)
    : short(note) ? t(`${rs(amount)} का ${note} लिया`, `${rs(amount)} ka ${note} liya`)
    : t(`${rs(amount)} का उधार लिया`, `${rs(amount)} ka udhaar liya`)
  const state = (c: Person, n: number, now: string) =>
    n > 0 ? t(`${who(c)} पर ${now}${rs(n)} बाकी हैं।`, `${who(c)} par ${now}${rs(n)} baaki hain.`)
    : n < 0 ? t(`${who(c)} के ${rs(-n)} एडवांस जमा हैं।`, `${who(c)} ke ${rs(-n)} advance jama hain.`)
    : t(`${who(c)} का हिसाब साफ है।`, `${who(c)} ka hisaab saaf hai.`)
  return {
    readback({ action, customer, amount, target, note }) {
      const was = target?.amount ?? 0
      const n = amount ?? 0
      if (action === 'change_amount') {
        return t(`${who(customer)} की एंट्री ${was} से ${rs(n)} कर दूँ?`, `${who(customer)} ki entry ${was} se ${rs(n)} kar doon?`)
      }
      if (action === 'cancel_last') {
        return t(`${who(customer)} की ${rs(was)} की एंट्री हटा दूँ?`, `${who(customer)} ki ${rs(was)} ki entry hata doon?`)
      }
      return `${t('जी', 'Haan ji')}, ${who(customer)} ${t('ने', 'ne')} ${did({ action, customer, amount: n, note })}${t('।', '.')} ${save}`
    },
    readbackAll(lines) {
      const said = lines.map((line, i) => {
        const same = i > 0 && who(lines[i - 1]!.customer) === who(line.customer)
        return same ? did(line) : `${who(line.customer)} ${t('ने', 'ne')} ${did(line)}`
      })
      return `${t('जी', 'Haan ji')}, ${said.slice(0, -1).join(', ')} ${t('और', 'aur')} ${said.at(-1)}${t('।', '.')} ${save}`
    },
    whichOne(name, abouts) {
      const known = abouts.filter(Boolean)
      return known.length ? t(`कौन से ${name}: ${known.join(', या ')}?`, `Kaun se ${name}: ${known.join(', ya ')}?`)
        : t(`कौन से ${name}?`, `Kaun se ${name}?`)
    },
    newCustomer(name, entries) {
      const all = entries.map((e) => (e.action === 'payment' ? t(`${rs(e.amount)} जमा`, `${rs(e.amount)} jama`)
        : t(`${rs(e.amount)} उधार`, `${rs(e.amount)} udhaar`))).join(t(' और ', ' aur '))
      return t(`${name} नए ग्राहक हैं। ${all} के साथ जोड़ दूँ?`, `${name} naye grahak hain. ${all} ke saath jod doon?`)
    },
    askPhone: (name) => t(`${name} नए ग्राहक हैं। उनका नंबर जोड़ना है?`, `${name} naye grahak hain. Unka number jodna hai?`),
    already: (name) => t(`${name} पहले से आपके खाते में हैं।`, `${name} pehle se aapke khaate mein hain.`),
    saveToOwner: (name, n) =>
      t(`यह नंबर ${name} का है। ${rs(n)} ${name} के खाते में लिखूँ?`, `Yeh number ${name} ka hai. ${rs(n)} ${name} ke khaate mein likhoon?`),
    savedNow: (c, n) => `${t('हो गया।', 'Ho gaya.')} ${state(c, n, t('अब ', 'ab '))}`,
    allSaved: t('हो गया। सब सेव है।', 'Ho gaya. Sab save hai.'),
    owes: (c, n) => state(c, n, ''),
    unclear: t('माफ़ कीजिए, समझ नहीं आया। एक बार फिर बोलिए?', 'Maaf kijiye, samajh nahi aaya. Ek baar phir boliye?'),
    advance: (c, due, extra) => (due > 0
      ? t(`${who(c)} पर ${rs(due)} ही बाकी थे। ${rs(extra)} एडवांस रखूँ?`, `${who(c)} par ${rs(due)} hi baaki the. ${rs(extra)} advance rakhoon?`)
      : t(`${who(c)} पर कुछ बाकी नहीं था। ${rs(extra)} एडवांस रखूँ?`, `${who(c)} par kuch baaki nahi tha. ${rs(extra)} advance rakhoon?`)),
  }
}

const all: Record<Lang, Speech> = { en: english, hi: hindi('hi'), hinglish: hindi('hinglish') }
export const speech = (lang: Lang): Speech => all[lang]
