/**
 * Sample backend. It follows the shared contract and the demo shop seed table, so the app
 * runs without AWS. Sentences are read by lib/read.ts.
 */
import { normalizePhone } from './lib/phone'
import { readChoice, readSentence } from './lib/read'
import { whatsapp } from './lib/sentences'
import type {
  Backend,
  Entry,
  EntryType,
  LedgerCustomer,
  Summary,
} from './lib/types'
import sample from './sample-shop.json'

const DAY = 86_400_000
const OVERDUE_DAYS = 7

interface Person {
  id: string
  name: string
  name_hi: string
  description: string
  description_hi: string
  phone: string | null
}
type SeedEntry = [daysAgo: number, type: EntryType, amount: number, note: string]
export interface SeedPerson extends Omit<Person, 'phone'> {
  phone?: string
  /** Pays, on each 1st of the month, whatever the entries before it add up to. */
  clears_on_first?: boolean
  entries: SeedEntry[]
}

/** The same file as backend/shared/sample_shop.json. A backend test checks that they stay equal. */
const SAMPLE_SHOP = sample as SeedPerson[]
const HISTORY_DAYS = 60
const MINUTE = 60_000
const IST = 5.5 * 60 * MINUTE

/** `minutes` after midnight in India, so many days ago. */
const at = (now: number, daysAgo: number, minutes: number) =>
  Math.floor((now + IST) / DAY) * DAY - daysAgo * DAY + minutes * MINUTE - IST

/** One customer's entries with real times in shop hours. The same rules as backend/shared/seed_data.py. */
function entriesWithTimes(person: SeedPerson, now: number) {
  // Never later in the day than it is now, because days are counted in blocks of 24 hours.
  const openFor = Math.min(780, Math.max(30, Math.floor(((now + IST) % DAY) / MINUTE) - 480))
  const rows = person.entries.map(([daysAgo, type, amount, note], i) => {
    const nth = Number(person.id.slice(1)) * 5 + i
    return { ts: daysAgo === 0 ? now - (5 + nth) * MINUTE : at(now, daysAgo, 480 + ((nth * 97) % openFor)), type, amount, note }
  })
  if (person.clears_on_first) {
    for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo--) {
      const ts = at(now, daysAgo, 465)
      if (new Date(ts + IST).getUTCDate() !== 1 || ts > now) continue
      const due = rows.reduce((sum, r) => (r.ts < ts ? sum + signed(r.type, r.amount) : sum), 0)
      if (due > 0) rows.push({ ts, type: 'payment', amount: due, note: '1 tareekh ka hisaab, UPI' })
    }
  }
  return rows.sort((a, b) => a.ts - b.ts)
}

interface StoredEntry extends Entry {
  customer_id: string
}

const has = (w: string[], ...any: string[]) => any.some((x) => w.includes(x))
const words = (text: string) =>
  text.toLowerCase().normalize('NFC').replace(/[,.?!।]/g, ' ').split(/\s+/).filter(Boolean)

/** Sentences the sample mic "hears", in the order of the demo script. */
const SCRIPT = [
  'Kavita ne ek sau bees liye aur Rafiq ne do sau diye',
  'Lakshmi ne gajar li',
  'Suresh ne do sau ka udhaar liya',
  'Gurpreet ka kitna baaki hai',
  'Rafiq ki pehle wali entry galat thi, ek sau pachaas likho',
  'Naya customer Rohit sau rupaye udhaar',
]

const rupees = (n: number) => n.toLocaleString('en-IN')
const signed = (type: EntryType, amount: number) => (type === 'credit' ? amount : -amount)

export interface MockOptions {
  /** Multiplies every fake network delay. Tests use 0. */
  pace?: number
  now?: () => number
  /** The customers it starts with. Tests use a small fixed shop. */
  shop?: SeedPerson[]
}

export function createMockBackend({ pace = 1, now = Date.now, shop = SAMPLE_SHOP }: MockOptions = {}): Backend {
  let people: Person[] = []
  let entries: StoredEntry[] = []
  let serial = 0
  let line = 0
  let nextHeard: string | null = null

  const newId = () => `e${String(++serial).padStart(4, '0')}`

  const seed = () => {
    people = shop.map(({ id, name, name_hi, description, description_hi, phone = null }) => ({
      id, name, name_hi, description, description_hi, phone,
    }))
    entries = shop.flatMap((person) =>
      entriesWithTimes(person, now()).map(({ ts, type, amount, note }) => ({
        customer_id: person.id, entry_id: newId(), ts: new Date(ts).toISOString(),
        type, amount, note, voided: false, voided_reason: null,
      })),
    )
    line = 0
    nextHeard = null
  }
  seed()

  const delay = (ms: number) =>
    pace === 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, ms * pace))

  const entriesOf = (id: string) =>
    entries.filter((e) => e.customer_id === id).sort((a, b) => b.ts.localeCompare(a.ts))
  const balanceOf = (id: string) =>
    entriesOf(id).reduce((sum, e) => (e.voided ? sum : sum + signed(e.type, e.amount)), 0)
  const latestOf = (id: string) => entriesOf(id).find((e) => !e.voided)

  const addEntry = (customer_id: string, type: EntryType, amount: number, note: string) => {
    // Strictly increasing, so a correction written in the same millisecond still sorts first.
    const newest = entriesOf(customer_id)[0]
    const ts = Math.max(now(), newest ? Date.parse(newest.ts) + 1 : 0)
    const entry_id = newId()
    entries.push({
      customer_id, entry_id, ts: new Date(ts).toISOString(), type, amount, note,
      voided: false, voided_reason: null,
    })
    return entry_id
  }

  const ledger = () => {
    const customers = people
      .map((p): LedgerCustomer => {
        const balance = balanceOf(p.id)
        const last = latestOf(p.id)
        const days = last ? Math.floor((now() - Date.parse(last.ts)) / DAY) : 0
        return {
          customer_id: p.id, name: p.name, name_hi: p.name_hi,
          description: p.description, description_hi: p.description_hi, phone: p.phone,
          balance, last_entry_ts: last?.ts ?? null, days_since_last_entry: days,
          overdue: balance > 0 && days >= OVERDUE_DAYS,
        }
      })
      .sort((a, b) => b.balance - a.balance)
    return { customers, total_due: customers.reduce((s, c) => s + Math.max(0, c.balance), 0) }
  }

  const reminders = () => ({
    reminders: ledger().customers.filter((c) => c.overdue).map((c) => {
      const message_hi = `नमस्ते ${c.name_hi} जी, शर्मा जनरल स्टोर से। आपके खाते में ${rupees(c.balance)} रुपये बाकी हैं। जब सुविधा हो, दे दीजिएगा। धन्यवाद।`
      return {
        customer_id: c.customer_id, name: c.name, balance: c.balance,
        days_since_last_entry: c.days_since_last_entry, message_hi,
        whatsapp_url: whatsapp(message_hi, c.phone),
      }
    }),
  })

  const summary = (): Summary => {
    const dayOf = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    const date = dayOf(now())
    const today = entries.filter((e) => !e.voided && dayOf(Date.parse(e.ts)) === date)
    const sum = (type: EntryType) => today.reduce((s, e) => (e.type === type ? s + e.amount : s), 0)
    const { customers, total_due } = ledger()
    const total_credit = sum('credit')
    const total_paid = sum('payment')
    return {
      date, total_credit, total_paid, entries_count: today.length, total_due,
      top_dues: customers.filter((c) => c.balance > 0).slice(0, 3)
        .map((c) => ({ name: c.name, balance: c.balance })),
      text_hi: `आज ${rupees(total_credit)} रुपये का उधार दिया, ${rupees(total_paid)} रुपये वापस आए। कुल बकाया ${rupees(total_due)} रुपये है।`,
    }
  }

  const hear = async () => {
    await delay(700)
    if (nextHeard) return nextHeard
    const heard = SCRIPT[line % SCRIPT.length] ?? ''
    line += 1
    return heard
  }

  const backend: Backend = {
    async getUploadUrl(ext) {
      await delay(120)
      return { upload_url: 'mock://upload', s3_key: `audio/sample.${ext}` }
    },
    uploadAudio: () => delay(260),
    async startTranscribe() {
      await delay(80)
      return { job_name: 'sample-job' }
    },
    pollTranscript: hear,
    whisper: async () => ({ transcript: await hear(), language: 'hindi' }),
    async interpret(transcript) {
      await delay(650)
      const r = await readSentence(transcript, ledger().customers, async (id) => entriesOf(id))
      nextHeard =
        r.status === 'needs_choice' ? 'auto driver'
        : r.status === 'ready' || (r.status === 'needs_new_customer' && r.new_customer_phone) ? 'haan sahi hai'
        : null
      return r
    },
    async interpretChoice(transcript, candidates) {
      await delay(400)
      const r = readChoice(transcript, candidates)
      if (r.status === 'chosen') nextHeard = 'haan sahi hai'
      return r
    },
    async interpretYesNo(transcript) {
      await delay(300)
      nextHeard = null
      const w = words(transcript)
      if (has(w, 'nahi', 'nahin', 'galat', 'no', 'नहीं', 'गलत')) return { status: 'no' }
      if (has(w, 'haan', 'han', 'sahi', 'yes', 'हाँ', 'हां', 'सही')) return { status: 'yes' }
      return { status: 'unclear' }
    },
    // No recorded voice here: the player falls back to the browser's own voice.
    speak: async () => ({ audio_base64: '', content_type: 'audio/mpeg' }),
    async saveEntry(body) {
      await delay(420)
      const person = people.find((p) => p.id === body.customer_id)
      if (!person) throw new Error('unknown customer')
      let entry_id = ''
      if (body.action === 'credit' || body.action === 'payment') {
        entry_id = addEntry(person.id, body.action, body.amount ?? 0, body.note ?? '')
      } else {
        const targetId = body.entry_id ?? latestOf(person.id)?.entry_id
        const target = entries.find((e) => e.entry_id === targetId)
        if (!target) throw new Error('no entry to correct')
        const change = body.action === 'change_amount'
        target.voided = true
        target.voided_reason = change ? 'amount corrected' : 'cancelled'
        entry_id = change
          ? addEntry(person.id, target.type, body.amount ?? 0, target.note)
          : target.entry_id
      }
      nextHeard = null
      return { ok: true, entry_id, balance: balanceOf(person.id) }
    },
    async saveEntries({ entries: lines, transcript }) {
      const saved = []
      for (const one of lines) saved.push(await backend.saveEntry({ ...one, transcript }))
      if (!saved[0]) throw new Error('nothing to save')
      return saved[0]
    },
    async createCustomer({ name, name_hi, description, phone: raw }) {
      await delay(300)
      const phone = raw ? normalizePhone(raw) : null
      if (raw && !phone) throw new Error('not a mobile number')
      const same = phone && people.find((p) => p.phone === phone)
      if (same) return { customer_id: same.id, name: same.name, existing: true }
      const id = `c${String(people.length + 1).padStart(3, '0')}`
      people.push({ id, name, name_hi, description, description_hi: description, phone })
      return { customer_id: id, name, existing: false }
    },
    async setPhone(id, raw) {
      await delay(300)
      const phone = normalizePhone(raw)
      const person = people.find((p) => p.id === id)
      if (!person || !phone || people.some((p) => p.phone === phone && p.id !== id)) throw new Error('phone not saved')
      person.phone = phone
      return { customer_id: id, phone }
    },
    async getLedger() {
      await delay(380)
      return ledger()
    },
    async getEntries(id) {
      await delay(260)
      return { entries: entriesOf(id).map(({ customer_id: _owner, ...entry }) => entry) }
    },
    async getReminders() {
      await delay(360)
      return reminders()
    },
    async refreshReminders() {
      await delay(800)
      return reminders()
    },
    async getSummary() {
      await delay(360)
      return summary()
    },
    async refreshSummary() {
      await delay(700)
      return summary()
    },
    async resetDemo() {
      await delay(400)
      seed()
      return { ok: true }
    },
  }
  return backend
}
