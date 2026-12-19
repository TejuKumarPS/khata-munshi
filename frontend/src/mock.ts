/**
 * Sample backend. It follows the shared contract and the demo shop seed table, so the app
 * runs without AWS. The small sentence reader below exists only here: in production that
 * work belongs to the khata-voice Lambda.
 */
import type {
  Backend,
  Candidate,
  CustomerRef,
  Entry,
  EntryType,
  InterpretResponse,
  LedgerCustomer,
  Summary,
} from './lib/types'

const DAY = 86_400_000
const OVERDUE_DAYS = 7

interface Person {
  id: string
  name: string
  name_hi: string
  description: string
  description_hi: string
}
type SeedEntry = [type: EntryType, amount: number, daysAgo: number, note: string]
type SeedPerson = [id: string, name: string, hi: string, about: string, aboutHi: string, rows: SeedEntry[]]

const SEED: SeedPerson[] = [
  ['c001', 'Ramesh', 'रमेश', 'dairy wala', 'डेयरी वाला', [['credit', 250, 9, 'gud, chai patti'], ['credit', 200, 16, 'moongphali']]],
  ['c002', 'Ramesh', 'रमेश', 'bhaiya, B-block', 'भैया, बी-ब्लॉक', [['credit', 700, 15, 'kambal'], ['payment', 300, 21, ''], ['credit', 800, 27, 'atta, tel']]],
  ['c003', 'Sunita', 'सुनीता', 'aunty, 2nd floor', 'आंटी, दूसरी मंज़िल', [['credit', 120, 3, 'gajak'], ['credit', 180, 10, 'doodh, adrak']]],
  ['c004', 'Mohan', 'मोहन', 'chacha, tailor', 'चाचा, दर्जी', [['payment', 350, 6, ''], ['credit', 350, 14, 'chai patti, cheeni']]],
  ['c005', 'Priya', 'प्रिया', 'hostel student', 'हॉस्टल वाली', [['credit', 60, 1, 'maggi, coffee'], ['credit', 120, 6, 'cold cream']]],
  ['c006', 'Aslam', 'असलम', 'rickshaw wala', 'रिक्शा वाला', [['credit', 240, 11, 'sarson tel'], ['credit', 400, 19, 'mufflers']]],
  ['c007', 'Geeta', 'गीता', 'maid, Mehta ji ke ghar', 'मेहता जी के घर की कामवाली', [['payment', 200, 12, ''], ['credit', 200, 20, 'daal']]],
  ['c008', 'Vikram', 'विक्रम', 'gym trainer', 'जिम ट्रेनर', [['credit', 450, 8, 'peanut butter'], ['payment', 200, 15, ''], ['credit', 700, 22, 'ghee']]],
  ['c009', 'Kamla', 'कमला', 'sabzi wali', 'सब्ज़ी वाली', [['credit', 220, 2, 'chawal'], ['payment', 100, 9, ''], ['credit', 100, 13, 'namak, tel']]],
  ['c010', 'Imran', 'इमरान', 'electrician', 'इलेक्ट्रीशियन', [['payment', 150, 3, ''], ['credit', 150, 11, 'battery, bulb']]],
  ['c011', 'Pooja', 'पूजा', 'school teacher', 'स्कूल की टीचर', [['credit', 200, 20, 'heater wire'], ['credit', 300, 28, 'atta']]],
  ['c012', 'Deepak', 'दीपक', 'paas wali dukaan', 'बगल की दुकान', [['credit', 50, 4, 'gajak'], ['credit', 25, 12, 'machis']]],
]

interface StoredEntry extends Entry {
  customer_id: string
}

const NUMBER_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7,
  aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachaas: 50, pachas: 50, saath: 60,
  sattar: 70, assi: 80, nabbe: 90, one: 1, two: 2, three: 3, five: 5, fifty: 50,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  बीस: 20, पचास: 50,
}
const SCALES: Record<string, number> = {
  sau: 100, hundred: 100, सौ: 100, hazaar: 1000, hazar: 1000, thousand: 1000, हज़ार: 1000, हजार: 1000,
}

const words = (text: string) =>
  text.toLowerCase().normalize('NFC').replace(/[₹,.?!।"'“”]/g, ' ').split(/\s+/).filter(Boolean)

export function readAmount(text: string): number | null {
  let total = 0
  let current = 0
  let seen = false
  for (const w of words(text.replace(/(\d),(\d)/g, '$1$2'))) {
    const unit = /^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w]
    const scale = SCALES[w]
    if (unit !== undefined) {
      current += unit
      seen = true
    } else if (scale !== undefined) {
      total += (current || 1) * scale
      current = 0
      seen = true
    } else if (seen) {
      break
    }
  }
  const amount = total + current
  return seen && amount >= 1 && amount <= 999_999 ? amount : null
}

const has = (list: string[], ...any: string[]) => any.some((w) => list.includes(w))

/** Sentences the sample mic "hears", in the order of the demo script. */
const SCRIPT = [
  'Ramesh ne do sau ka udhaar liya',
  'Aslam ne paanch sau rupaye wapas diye',
  'Vikram ka kitna baaki hai',
  'Aslam ki pehle wali entry galat thi, teen sau likho',
  'Sunita ne ek sau pachaas ka udhaar liya, chai patti',
  'Naya customer Rohit sau rupaye udhaar',
]

const rupees = (n: number) => n.toLocaleString('en-IN')
const signed = (type: EntryType, amount: number) => (type === 'credit' ? amount : -amount)
const toRef = (p: Person): CustomerRef => ({ id: p.id, name: p.name, description: p.description })
const shortHi = (p: Person) => p.description_hi.split(',')[0] ?? ''
const spoken = (p: Person) => (shortHi(p) ? `${p.name_hi}, ${shortHi(p)}` : p.name_hi)

export interface MockOptions {
  /** Multiplies every fake network delay. Tests use 0. */
  pace?: number
  now?: () => number
}

export function createMockBackend({ pace = 1, now = Date.now }: MockOptions = {}): Backend {
  let people: Person[] = []
  let entries: StoredEntry[] = []
  let serial = 0
  let line = 0
  let nextHeard: string | null = null
  let lastTouched: string | null = null

  const newId = () => `e${String(++serial).padStart(4, '0')}`

  const seed = () => {
    people = SEED.map(([id, name, name_hi, description, description_hi]) => ({
      id, name, name_hi, description, description_hi,
    }))
    entries = SEED.flatMap(([customer_id, , , , , rows]) =>
      rows.map(([type, amount, daysAgo, note]) => ({
        customer_id, entry_id: newId(), ts: new Date(now() - daysAgo * DAY).toISOString(),
        type, amount, note, voided: false, voided_reason: null,
      })),
    )
    line = 0
    nextHeard = null
    lastTouched = null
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
          description: p.description, description_hi: p.description_hi,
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
        whatsapp_url: `https://wa.me/?text=${encodeURIComponent(message_hi)}`,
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

  const findPeople = (w: string[]) => {
    const named = people.filter((p) => w.includes(p.name.toLowerCase()) || w.includes(p.name_hi))
    if (named.length < 2) return named
    const narrowed = named.filter((p) =>
      words(`${p.description} ${p.description_hi}`).some(
        (d) => d.length > 3 && d !== 'wala' && d !== 'वाला' && w.includes(d),
      ),
    )
    return narrowed.length ? narrowed : named
  }

  const interpret = (transcript: string): InterpretResponse => {
    const w = words(transcript)
    const unclear: InterpretResponse = {
      status: 'unclear', readback_text: 'समझ नहीं आया, फिर से बोलिए।', transcript,
    }
    const amount = readAmount(transcript)
    const action =
      has(w, 'kitna', 'kitne', 'कितना', 'कितने', 'balance', 'owe', 'owes') ? 'query_balance'
      : has(w, 'hata', 'hatao', 'cancel', 'हटा', 'हटाओ', 'delete') ? 'cancel_last'
      : has(w, 'galat', 'गलत', 'ग़लत', 'wrong', 'badlo') ? 'change_amount'
      : has(w, 'wapas', 'vapas', 'jama', 'diye', 'chukaye', 'वापस', 'जमा', 'दिए', 'paid') ? 'payment'
      : has(w, 'udhaar', 'udhar', 'liya', 'उधार', 'लिया', 'ली', 'credit', 'took') ? 'credit'
      : null
    if (!action) return unclear
    if (action !== 'query_balance' && action !== 'cancel_last' && amount === null) return unclear

    const matches = findPeople(w)
    if (!matches.length && (action === 'change_amount' || action === 'cancel_last')) {
      const last = people.find((p) => p.id === lastTouched)
      if (last) matches.push(last)
    }

    const isNew = action === 'credit' || action === 'payment'
    const comma = transcript.indexOf(',')
    const note = comma > 0 && isNew ? transcript.slice(comma + 1).trim() : ''

    if (!matches.length) {
      const at = w.findIndex((x) => x === 'customer' || x === 'ग्राहक')
      const raw = at >= 0 ? w[at + 1] : w[0]
      const notAName = !raw || /^\d/.test(raw) || raw in NUMBER_WORDS || raw in SCALES
      if (!isNew || notAName || amount === null) return unclear
      const name = raw.charAt(0).toUpperCase() + raw.slice(1)
      return {
        status: 'needs_new_customer', action, new_customer_name: name, amount, note, transcript,
        readback_text: `नया ग्राहक ${name}। ${amount} रुपये ${action === 'credit' ? 'उधार' : 'वापस'} लिख दूँ?`,
      }
    }

    const describe = (p: Person): Candidate | null => {
      const base = { ...toRef(p), target_entry: null, balance_after: null }
      const value = amount ?? 0
      if (action === 'query_balance') {
        return { ...base, confirm_text: `${spoken(p)} का कुल बकाया ${rupees(balanceOf(p.id))} रुपये है।` }
      }
      if (action === 'credit' || action === 'payment') {
        return {
          ...base, balance_after: balanceOf(p.id) + signed(action, value),
          confirm_text: `${spoken(p)}। ${rupees(value)} रुपये ${action === 'credit' ? 'उधार' : 'वापस'}। सही है?`,
        }
      }
      const last = latestOf(p.id)
      if (!last) return null
      const without = balanceOf(p.id) - signed(last.type, last.amount)
      const cancel = action === 'cancel_last'
      return {
        ...base,
        target_entry: { entry_id: last.entry_id, type: last.type, amount: last.amount, ts: last.ts },
        balance_after: cancel ? without : without + signed(last.type, value),
        confirm_text: cancel
          ? `${spoken(p)} की आख़िरी एंट्री, ${last.amount} रुपये, हटा दूँ?`
          : `${spoken(p)} की आख़िरी एंट्री ${last.amount} से ${value} रुपये करूँ?`,
      }
    }

    const candidates = matches.map(describe).filter((c) => c !== null)
    const [only] = candidates
    const [first] = matches
    if (!only || !first) return unclear
    if (candidates.length > 1) {
      return {
        status: 'needs_choice', action, amount, note, candidates, transcript,
        question_text: `कौन सा ${first.name_hi}? ${matches.map(shortHi).join(' या ')}?`,
      }
    }
    const customer = { id: only.id, name: only.name, description: only.description }
    if (action === 'query_balance') {
      return {
        status: 'answer', customer, balance: balanceOf(only.id),
        readback_text: only.confirm_text, transcript,
      }
    }
    return {
      status: 'ready', action, customer, amount, note, transcript,
      target_entry: only.target_entry ?? null, balance_after: only.balance_after ?? null,
      readback_text: only.confirm_text,
    }
  }

  return {
    async getUploadUrl(ext) {
      await delay(120)
      return { upload_url: 'mock://upload', s3_key: `audio/sample.${ext}` }
    },
    uploadAudio: () => delay(260),
    async startTranscribe() {
      await delay(80)
      return { job_name: 'sample-job' }
    },
    async pollTranscript() {
      await delay(700)
      if (nextHeard) return nextHeard
      const heard = SCRIPT[line % SCRIPT.length] ?? ''
      line += 1
      return heard
    },
    async interpret(transcript) {
      await delay(650)
      const r = interpret(transcript)
      nextHeard =
        r.status === 'needs_choice' ? 'dairy wala'
        : r.status === 'ready' || r.status === 'needs_new_customer' ? 'haan sahi hai'
        : null
      return r
    },
    async interpretChoice(transcript, candidates) {
      await delay(400)
      const w = words(transcript)
      const hits = candidates.filter((c) => words(c.description).some((d) => d !== 'wala' && w.includes(d)))
      const [one] = hits
      if (hits.length !== 1 || !one) return { status: 'unclear' }
      nextHeard = 'haan sahi hai'
      return { status: 'chosen', customer_id: one.id }
    },
    async interpretYesNo(transcript) {
      await delay(300)
      nextHeard = null
      const w = words(transcript)
      if (has(w, 'nahi', 'nahin', 'galat', 'no', 'नहीं', 'गलत')) return { status: 'no' }
      if (has(w, 'haan', 'han', 'sahi', 'yes', 'हाँ', 'हां', 'सही')) return { status: 'yes' }
      return { status: 'unclear' }
    },
    // No recorded voice here: the player falls back to the browser's own Hindi voice.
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
      lastTouched = person.id
      return { ok: true, entry_id, balance: balanceOf(person.id) }
    },
    async createCustomer({ name, name_hi, description }) {
      await delay(300)
      const id = `c${String(people.length + 1).padStart(3, '0')}`
      people.push({ id, name, name_hi, description, description_hi: description })
      return { customer_id: id, name }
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
}
