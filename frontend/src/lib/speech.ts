import type { Lang } from './lang'
import * as english from './sentences'
import { vary } from './sentences'
import type { Action, CustomerRef, EntryType, Expect, TargetEntry } from './types'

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
  howMuch(name: string, action: EntryType): string
  /** Gave more than was due. */
  overpaid(customer: Person, due: number, gave: number, extra: number): string
  keepIt(extra: number): string
  again: Record<Expect, string>
}

const who = (c: Person) => (c.description ? `${c.name}, ${c.description},` : c.name)
const short = (note = '') => (note && note.split(/\s+/).length <= 3 ? note : '')

/** Amounts with a name of their own in Hindi. */
const NAMED: Record<number, [string, string]> = {
  150: ['डेढ़ सौ', 'dedh sau'], 250: ['ढाई सौ', 'dhai sau'], 1500: ['डेढ़ हज़ार', 'dedh hazaar'], 2500: ['ढाई हज़ार', 'dhai hazaar'],
}

function hindi(letters: 'hi' | 'hinglish'): Speech {
  /** The same sentence in Hindi letters and in English letters. */
  const t = (hi: string, hinglish: string) => (letters === 'hi' ? hi : hinglish)
  const save = () => vary([t('सेव कर दूँ?', 'Save kar doon?'), t('लिख दूँ?', 'Likh doon?')])
  const yes = () => vary([t('अच्छा जी', 'Achha ji'), t('ठीक है', 'Theek hai'), t('हाँ जी', 'Haan ji')])
  const num = (n: number) => (NAMED[n] ? t(...NAMED[n]) : String(n))
  const rs = (n: number) => t(`${num(n)} रुपये`, `${num(n)} rupaye`)
  const did = ({ action, amount, note }: Line) =>
    action === 'payment' ? t(`${rs(amount)} वापस दिए`, `${rs(amount)} wapas diye`)
    : short(note) ? t(`${rs(amount)} का ${note} लिया`, `${rs(amount)} ka ${note} liya`)
    : t(`${rs(amount)} का उधार लिया`, `${rs(amount)} ka udhaar liya`)
  const state = (c: Person, n: number, now: string) =>
    n > 0 ? t(`${who(c)} पर ${now}${rs(n)} बाकी हैं।`, `${who(c)} par ${now}${rs(n)} baaki hain.`)
    : n < 0 ? t(`${who(c)} के ${rs(-n)} जमा हैं।`, `${who(c)} ke ${rs(-n)} jama hain.`)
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
      return `${yes()}, ${who(customer)} ${t('ने', 'ne')} ${did({ action, customer, amount: n, note })}${t('।', '.')} ${save()}`
    },
    readbackAll(lines) {
      const said = lines.map((line, i) => {
        const same = i > 0 && who(lines[i - 1]!.customer) === who(line.customer)
        return same ? did(line) : `${who(line.customer)} ${t('ने', 'ne')} ${did(line)}`
      })
      return `${yes()}, ${said.slice(0, -1).join(', ')} ${t('और', 'aur')} ${said.at(-1)}${t('।', '.')} ${save()}`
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
    howMuch: (name, action) => (action === 'credit'
      ? t(`${name} ने कितने का लिया?`, `${name} ne kitne ka liya?`) : t(`${name} ने कितने दिए?`, `${name} ne kitne diye?`)),
    overpaid: (c, due, gave, extra) => (due > 0
      ? t(`${who(c)} को ${due} देने थे, ${gave} दिए। ${extra} वापस दिए?`, `${who(c)} ko ${due} dene the, ${gave} diye. ${extra} wapas diye?`)
      : t(`${who(c)} पर कुछ बाकी नहीं था, और ${gave} दिए। वापस कर दिए?`, `${who(c)} par kuch baaki nahi tha, aur ${gave} diye. Wapas kar diye?`)),
    keepIt: (extra) => t(`ठीक है। ${rs(extra)} अगली बार के लिए रख दूँ?`, `Theek hai. ${rs(extra)} agli baar ke liye rakh doon?`),
    again: {
      yes_no: t('माफ़ कीजिए, हाँ या ना?', 'Maaf kijiye, haan ya na?'),
      amount: t('माफ़ कीजिए, कितने रुपये?', 'Maaf kijiye, kitne rupaye?'),
      customer_choice: t('माफ़ कीजिए, कौन से वाले?', 'Maaf kijiye, kaun se wale?'),
      overpay_choice: t('माफ़ कीजिए, पैसे वापस दिए?', 'Maaf kijiye, paise wapas diye?'),
    },
  }
}

const all: Record<Lang, Speech> = { en: english, hi: hindi('hi'), hinglish: hindi('hinglish') }
export const speech = (lang: Lang): Speech => all[lang]
