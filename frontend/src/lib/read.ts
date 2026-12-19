/**
 * Reads one simple ledger sentence by fixed rules, in English, Hinglish or Hindi.
 * The backend's AI model reads sentences first. This takes over when the model gives no answer,
 * and it is also what sample mode uses. When a sentence can be read two ways it says "unclear":
 * asking again is better than writing the wrong amount.
 */
import { MAX_AMOUNT } from './format'
import { latin } from './names'
import { takePhone } from './phone'
import { newCustomer, owes, readback, readbackAll, spokenAs, unclear as sorry, whichOne } from './sentences'
import type {
  Action, Candidate, ChooseResponse, CustomerRef, Entry, ExtraEntry, InterpretResponse, LedgerCustomer, YesNoResponse,
} from './types'

/** Ignores case, accents, and the dots Hindi spelling often leaves out. */
const fold = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[\u093c\u0300-\u036f]/g, '').replace(/\u0901/g, '\u0902')

const list = (text: string) => new Set(fold(text).split(/\s+/).filter(Boolean))

const words = (text: string) =>
  fold(text)
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(\d)k\b/g, '$1000')
    .replace(/(\d)\.0+(?!\d)/g, '$1')
    .replace(/(\d)\.(?=\d)/g, '$1_')
    .replace(/₹/g, ' rs ')
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, ' ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .split(/\s+/)
    .filter(Boolean)

// ---------------------------------------------------------------- amounts

const UNITS = new Map<string, number>()
/** One entry per number, counting up from `from`. Spellings of the same number share a "/". */
const count = (from: number, text: string, step = 1) =>
  text.trim().split(/\s+/).forEach((spellings, i) => {
    for (const s of spellings.split('/')) UNITS.set(fold(s), from + i * step)
  })
count(1, `ek do teen char/chaar paanch/panch chhe/che/chhah saat aath nau das
  gyarah/gyaarah barah/baarah terah chaudah pandrah solah satrah atharah/attharah unnis bees/bis
  ikkis/ikkees bais/baais teis/teyis chaubis/chaubees pachees/pachis/pachchees chhabbis sattais atthais untees tees/tis
  ikattis battis taintis chauntis paintis chhattis saintis adtis untalis chalis/chaalis/chalees
  iktalis bayalis taintalis chavalis paintalis chhiyalis saintalis adtalis unchas pachaas/pachas/pachaas
  ikyavan bavan tirpan chauvan pachpan chhappan sattavan atthavan unsath saath/sath
  iksath basath tirsath chausath painsath chhiyasath sadsath adsath unhattar sattar
  ikhattar bahattar tihattar chauhattar pachhattar/pachattar/pichhattar chhihattar satattar athattar unasi assi
  ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi atthasi navasi nabbe
  ikyanve banve tiranve chauranve pachanve chhiyanve sattanve atthanve ninyanve`)
count(1, `एक दो तीन चार पांच छह/छः/छे सात आठ नौ दस
  ग्यारह बारह तेरह चौदह पंद्रह/पन्द्रह सोलह सत्रह अठारह उन्नीस बीस
  इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस
  इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस
  इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास
  इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ
  इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर
  इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी
  इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे
  इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे`)
count(1, `one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
  sixteen seventeen eighteen nineteen`)
count(20, 'twenty thirty forty/fourty fifty sixty seventy eighty ninety', 10)
/** "One and a half" and "two and a half", only ever said before a hundred or a thousand. */
for (const w of list('dedh डेढ़')) UNITS.set(w, 1.5)
for (const w of list('dhai dhaai ढाई')) UNITS.set(w, 2.5)

const SCALES = new Map<string, number>()
for (const w of list('sau hundred सौ')) SCALES.set(w, 100)
for (const w of list('hazaar hazar hajaar hajar thousand हज़ार')) SCALES.set(w, 1000)
for (const w of list('lakh लाख')) SCALES.set(w, 100_000)

/** "Half more", "a quarter more" and "a quarter less" than the number that follows. */
const PARTS = new Map<string, number>()
for (const w of list('saade sadhe saadhe साढ़े')) PARTS.set(w, 0.5)
for (const w of list('sava sawa सवा')) PARTS.set(w, 0.25)
for (const w of list('paune पौने')) PARTS.set(w, -0.25)

const RUPEES = list('rs rupee rupees rupaye rupay rupaiye rupaya rupaiya rupe रुपये रुपए रुपया रूपये रुपयों')
const GOODS = list(`kg kgs kilo kilos g gm gms gram grams l ltr litre litres liter liters ml packet packets
  pkt piece pieces pcs dozen bottle bottles st nd rd th floor din days day baje am pm
  किलो ग्राम लीटर पैकेट दर्जन बोतल दिन बजे`)
const NOT = list('nahi nahin nahii mat na not didn don didnt dont never no नहीं मत ना')

interface Figure {
  value: number
  start: number
  end: number
}

/** Also ordinary words ("likh do", "ke saath"), so they need a number or rupees beside them. */
const counts = (w: string[], i: number): boolean => {
  const word = w[i] ?? ''
  const next = w[i + 1] ?? ''
  if (word === 'do' || word === 'दो') return SCALES.has(next) || RUPEES.has(next) || GOODS.has(next)
  if (word === 'saath' || word === 'sath') return SCALES.has(w[i - 1] ?? '') || RUPEES.has(next)
  return true
}

function figures(w: string[]): Figure[] {
  const found: Figure[] = []
  let i = 0
  while (i < w.length) {
    const start = i
    let total = 0
    let current = 0
    let part = 0
    let last: 'none' | 'tens' | 'unit' | 'scale' = 'none'
    for (; i < w.length; i++) {
      const word = w[i] ?? ''
      const digits = /^\d+(_\d+)?$/.test(word)
      const unit = digits ? Number(word.replace('_', '.')) : counts(w, i) ? UNITS.get(word) : undefined
      const scale = SCALES.get(word)
      const more = PARTS.get(word)
      if (more !== undefined && !part && (last === 'none' || last === 'scale')) {
        part = more
      } else if (unit !== undefined && (last === 'none' || last === 'scale' || (last === 'tens' && unit < 10))) {
        current += unit
        last = !digits && unit >= 20 && unit % 10 === 0 ? 'tens' : 'unit'
      } else if (scale !== undefined && last !== 'scale') {
        total += ((current || 1) + part) * scale
        current = 0
        part = 0
        last = 'scale'
      } else if (!(word === 'and' && last === 'scale' && UNITS.has(w[i + 1] ?? ''))) {
        break
      }
    }
    if (last === 'none') i = start + 1
    else found.push({ value: part ? NaN : total + current, start, end: i })
  }
  return found
}

function amountIn(w: string[], fixing: boolean): number | null {
  const after = (f: Figure) => w[f.end] ?? ''
  let left = figures(w).filter((f) => !GOODS.has(after(f)))
  const money = left.filter((f) => RUPEES.has(after(f)) || RUPEES.has(w[f.start - 1] ?? ''))
  if (money.length && !fixing) left = money
  if (fixing && left.length > 1) {
    // "250 nahi 150 likho", "from 250 to 150", "250 se 150 karo": the old amount is the one ruled out.
    const old = (f: Figure) => {
      const at = f.end + (RUPEES.has(after(f)) ? 1 : 0)
      const before = w[f.start - 1] ?? ''
      return NOT.has(w[at] ?? '') || w[at] === 'se' || w[at] === 'से' || before === 'from' || before === 'not'
    }
    left = left.filter((f) => !old(f))
  }
  const [only] = left
  if (!only || left.length > 1) return null
  return Number.isInteger(only.value) && only.value >= 1 && only.value <= 999_999 ? only.value : null
}

/** The one amount in a sentence, in whole rupees. Null if there is none, or more than one. */
export const readAmount = (text: string): number | null => amountIn(words(text), false)

// ---------------------------------------------------------------- people

const FILLER = list('wala wali wale waala waali waale ka ke ki ji jee the of and वाला वाली वाले का के की जी')
const about = (c: { description: string; description_hi?: string }) =>
  words(`${c.description} ${c.description_hi ?? ''}`).filter((d) => d.length > 1 && !FILLER.has(d) && !GOODS.has(d))

/** How many words of a name are said, in order, starting with the first. */
function saidOf(name: string, w: string[]): number {
  const parts = words(name)
  let best = 0
  w.forEach((_, at) => {
    let n = 0
    while (n < parts.length && w[at + n] === parts[n]) n++
    best = Math.max(best, n)
  })
  return best
}

const narrow = <T extends { description: string }>(people: T[], w: string[]): T[] => {
  const hits = people.map((p) => about(p).filter((d) => w.includes(d)).length)
  const most = Math.max(0, ...hits)
  return most ? people.filter((_, i) => hits[i] === most) : people
}

function findPeople(customers: LedgerCustomer[], w: string[]): LedgerCustomer[] {
  const english = w.map((x) => fold(latin(x)))
  const said = customers.map((c) => Math.max(saidOf(c.name, w), saidOf(c.name_hi, w), saidOf(c.name, english)))
  const most = Math.max(0, ...said)
  const named = customers.filter((_, i) => said[i] === most).sort((a, b) => a.customer_id.localeCompare(b.customer_id))
  return most ? narrow(named, w) : []
}

// ---------------------------------------------------------------- what happened

const ASK = list(`kitna kitne kitni owe owes balance batao bataao hisaab hisab much total
  कितना कितने कितनी बताओ हिसाब बैलेंस`)
const CANCEL = list('hata hatao hataao hatado cancel delete remove undo हटा हटाओ हटाइए मिटा कैंसल कैंसिल')
const CHANGE = list('galat wrong change badlo badal correct instead गलत बदलो बदल')
const PAID = list(`wapas vapas wapis vapis waapas jama chuka chukaya chukaye chukayi chukta lautaya lautaye paid pays
  repaid returned वापस जमा चुका चुकाया चुकाए चुकाये लौटाया लौटाए`)
const GOT = list('mile mil mila liya liye le aaye aaya aya got received receive collected took मिले मिल मिला लिया लिए लिये आए आया')
const TOOK = list(`took taken takes bought buys borrowed liya li liye lia le leke ली लिया लिए लिये ले`)
const LENT = list('udhaar udhar udhari credit lent उधार उधारी')
const WRITE = list('likh likho likhdo chadha chadhao chadhado khaate khate khata लिख लिखो चढ़ा चढ़ाओ खाते')
const GAVE = list('diya diye di de dia dediya dediye gave given give gives दिया दिए दिये दी दे')
const LEFT = list('baaki baki बाकी')

const has = (w: string[], set: Set<string>) => w.some((x) => set.has(x))

function actionIn(w: string[], people: LedgerCustomer[]): Action | 'query_balance' | null {
  const numbers = figures(w).length > 0
  if (has(w, ASK) && !numbers) return 'query_balance'
  if (has(w, CHANGE) && numbers) return 'change_amount'
  if (has(w, CANCEL)) return 'cancel_last'
  if (has(w, CHANGE) || has(w, NOT)) return null

  const names = new Set(people.flatMap((p) => [...words(`${p.name} ${p.name_hi}`), ...about(p), ...FILLER]))
  const isName = (x: string | undefined) => x !== undefined && names.has(x)
  // "Aslam se 200 mile", "received 200 from Aslam": money came in from the customer.
  const from = w.some((x, i) => ((x === 'se' || x === 'से') && isName(w[i - 1])) || (x === 'from' && isName(w[i + 1])))
  if (from) return has(w, GOT) || has(w, PAID) ? 'payment' : null
  if (has(w, PAID)) return has(w, TOOK) ? null : 'payment'

  const to = has(w, list('ko को to'))
  if (has(w, LENT)) return has(w, GAVE) && has(w, list('ne ने')) && !to ? null : 'credit'
  if (has(w, TOOK) || has(w, WRITE)) return 'credit'
  if (has(w, GAVE)) {
    // "Ramesh gave 200" is a payment, "gave Ramesh 200" is credit.
    const gave = w.findIndex((x) => GAVE.has(x))
    const english = (w[gave] ?? '').startsWith('g')
    return to || (english && !w.slice(0, gave).some(isName)) ? 'credit' : 'payment'
  }
  return has(w, LEFT) ? 'credit' : null
}

// ---------------------------------------------------------------- someone new

const SKIP = list('aaj kal today yesterday please ok okay add write naya naye nayi new customer grahak आज कल नया नई ग्राहक कस्टमर')
const NOBODY = list(`he she they i we you it my me us his her their someone usne unhone maine mujhe usko unko uska unka
  humne isne inhone us is main hum उसने उन्होंने मैंने उसको उनको हमने इसने`)
/** Words that say where someone lives or what they do, so "Karan Sai building" is Karan, of Sai building. */
const PLACE = list(`building bldg block flat floor gali galli road street colony nagar society tower apartment hostel house
  ghar shop dukaan dukan wala wali wale waala waali बिल्डिंग ब्लॉक फ्लैट गली रोड कॉलोनी नगर सोसाइटी हॉस्टल घर दुकान वाला वाली वाले`)
const ENDS = list('ne ko ka ke ki se par has ने को का के की से पर')

function newPerson(w: string[]): { name: string; about: string | null } | null {
  const stops = (x: string) =>
    ENDS.has(x) || UNITS.has(x) || SCALES.has(x) || PARTS.has(x) || RUPEES.has(x) || /^\d/.test(x) ||
    [PAID, TOOK, LENT, WRITE, GAVE, LEFT, SKIP].some((s) => s.has(x))
  const nameAt = (from: number) => {
    let at = from
    while (SKIP.has(w[at] ?? '')) at++
    const name: string[] = []
    for (; at < w.length && name.length < 4 && !stops(w[at] ?? ''); at++) name.push(w[at] ?? '')
    return name
  }
  const giver = w.findIndex((x) => x === 'to' || x === 'gave')
  let name = nameAt(0)
  if (!name.length && giver >= 0) name = nameAt(w.lastIndexOf('to') >= 0 ? w.lastIndexOf('to') + 1 : giver + 1)
  if (!name.length || name.some((x) => NOBODY.has(x) || x.length < 2)) return null
  const neat = (some: string[]) => some.map((x) => latin(x.charAt(0).toUpperCase() + x.slice(1))).join(' ')
  if (name.slice(1).some((x) => PLACE.has(x))) return { name: neat(name.slice(0, 1)), about: latin(name.slice(1).join(' ')).toLowerCase() }
  return { name: neat(name.slice(0, 3)), about: null }
}

// ---------------------------------------------------------------- the answer

function noteIn(text: string): string {
  const tail = text.slice(text.lastIndexOf(',') + 1).trim()
  if (!/,\s*\S/.test(text) || tail.length > 40) return ''
  const w = words(tail)
  const busy = [ASK, CANCEL, CHANGE, PAID, TOOK, LENT, WRITE, GAVE, LEFT, RUPEES, NOT].some((s) => has(w, s))
  return busy || figures(w).length ? '' : tail.replace(/[.!?।]+$/, '')
}

const signed = (type: string, amount: number) => (type === 'payment' ? -amount : amount)

type EntriesOf = (customerId: string) => Promise<Entry[]>

async function readOne(transcript: string, customers: LedgerCustomer[], entriesOf: EntriesOf): Promise<InterpretResponse> {
  const unclear: InterpretResponse = { status: 'unclear', readback_text: sorry, transcript }
  const { phone, rest } = takePhone(transcript)
  const w = words(rest)
  let people = findPeople(customers, w)
  // "Tailor chacha took 200": called by what they do, not by name.
  if (!people.length && w[0]) people = narrow(customers, w).filter((c) => about(c).includes(w[0] ?? ''))
  if (new Set(people.map((p) => words(p.name)[0])).size > 1) return unclear

  const action = actionIn(w, people)
  if (!action) return unclear
  const spoken = amountIn(w, action === 'change_amount')
  const needsAmount = action === 'credit' || action === 'payment' || action === 'change_amount'
  if (needsAmount ? spoken === null : spoken === null && figures(w).length > 0) return unclear
  const amount = needsAmount ? spoken : null
  const note = action === 'credit' || action === 'payment' ? noteIn(rest) : ''

  if (!people.length) {
    const person = action === 'credit' ? newPerson(w) : null
    if (!person || action !== 'credit' || amount === null) return unclear
    return {
      status: 'needs_new_customer', action, new_customer_name: person.name, amount, note, transcript,
      new_customer_description: person.about, new_customer_phone: phone,
      readback_text: newCustomer(person.name, [{ action, amount }]),
    }
  }

  const describe = async (c: LedgerCustomer): Promise<Candidate | null> => {
    const ref = { id: c.customer_id, name: c.name, description: c.description }
    const customer = spokenAs(ref, customers)
    if (action === 'query_balance') {
      return { ...ref, target_entry: null, balance_after: null, confirm_text: owes(customer, c.balance) }
    }
    if (action === 'credit' || action === 'payment') {
      return {
        ...ref, target_entry: null, balance_after: c.balance + signed(action, amount ?? 0),
        confirm_text: readback({ action, customer, amount, target: null, note }),
      }
    }
    const [last] = (await entriesOf(c.customer_id)).filter((e) => !e.voided).sort((a, b) => b.ts.localeCompare(a.ts))
    // "Cancel the 500 entry" must not cancel a different one.
    if (!last || (action === 'cancel_last' && spoken !== null && spoken !== last.amount)) return null
    const target = { entry_id: last.entry_id, type: last.type, amount: last.amount, ts: last.ts }
    return {
      ...ref, target_entry: target,
      balance_after: c.balance - signed(last.type, last.amount) + signed(last.type, amount ?? 0),
      confirm_text: readback({ action, customer, amount, target }),
    }
  }

  const candidates = (await Promise.all(people.map(describe))).filter((c) => c !== null)
  const [only] = candidates
  if (!only) return unclear
  if (candidates.length > 1) {
    return {
      status: 'needs_choice', action, amount, note, candidates, transcript,
      question_text: whichOne(only.name, candidates.map((c) => c.description)),
    }
  }
  const customer = { id: only.id, name: only.name, description: only.description }
  if (action === 'query_balance') {
    const balance = customers.find((c) => c.customer_id === only.id)?.balance ?? 0
    return { status: 'answer', customer, balance, readback_text: only.confirm_text, transcript }
  }
  return {
    status: 'ready', action, customer, amount, note, transcript,
    target_entry: only.target_entry ?? null, balance_after: only.balance_after ?? null,
    readback_text: only.confirm_text,
  }
}

/** "Kiran took 100 and paid back 50", or "Sunita took 100 and Aslam paid 50". Null if it is not that plain. */
async function readTwo(
  transcript: string, customers: LedgerCustomer[], entriesOf: EntriesOf,
): Promise<InterpretResponse | null> {
  const halves = transcript.split(/\s*[,;]\s*|\s+(?:aur|and|phir|then|और|फिर)\s+/i).filter((x) => x.trim())
  const [left = '', right = ''] = halves
  if (halves.length !== 2 || readAmount(left) === null) return null
  const first = await readOne(left, customers, entriesOf)
  if (first.status === 'unclear' || first.status === 'answer' || first.status === 'say' || first.status === 'needs_amount') return null
  const { action, amount, note } = first
  if ((action !== 'credit' && action !== 'payment') || amount === null) return null

  const w = words(right)
  if (findPeople(customers, w).length) {
    const second = await readOne(right, customers, entriesOf)
    if (first.status !== 'ready' || second.status !== 'ready' || first.customer.id === second.customer.id) return null
    if ((second.action !== 'credit' && second.action !== 'payment') || second.amount === null) return null
    const more: ExtraEntry[] = [{
      action: second.action, amount: second.amount, note: second.note, customer: second.customer,
      balance_after: second.balance_after,
    }]
    const lines = [first, second].map((r) => (
      { action: r.action, amount: r.amount ?? 0, note: r.note, customer: spokenAs(r.customer, customers) }
    ))
    return { ...first, transcript, more, readback_text: readbackAll(lines) }
  }
  // "and Meena paid 50" is about someone else, even if Meena is not in the khata yet.
  const paid = amountIn(w, false)
  if (newPerson(w) || paid === null) return null
  const name = first.status === 'ready' ? first.customer.name
    : first.status === 'needs_choice' ? (first.candidates[0]?.name ?? '') : first.new_customer_name
  const what = actionIn([...words(name).slice(0, 1), ...w], [
    { customer_id: '', name, name_hi: '', description: '', description_hi: '' } as LedgerCustomer,
  ])
  if (what !== 'credit' && what !== 'payment') return null
  const more: ExtraEntry[] = [{ action: what, amount: paid, note: '' }]
  const after = <T extends { balance_after?: number | null }>(x: T): T =>
    ({ ...x, balance_after: x.balance_after == null ? null : x.balance_after + signed(what, paid) })
  const say = (customer: CustomerRef) =>
    readbackAll([{ action, amount, note }, ...more].map((line) => ({ ...line, customer: spokenAs(customer, customers) })))
  if (first.status === 'ready') return { ...after(first), transcript, more, readback_text: say(first.customer) }
  if (first.status === 'needs_choice') {
    return { ...first, transcript, more, candidates: first.candidates.map((c) => ({ ...after(c), confirm_text: say(c) })) }
  }
  return { ...first, transcript, more }
}

/**
 * @param entriesOf only asked for when the sentence corrects or cancels an entry
 */
export async function readSentence(
  transcript: string, customers: LedgerCustomer[], entriesOf: EntriesOf,
): Promise<InterpretResponse> {
  const one = await readOne(transcript, customers, entriesOf)
  return one.status === 'unclear' ? ((await readTwo(transcript, customers, entriesOf)) ?? one) : one
}

/**
 * The AI's answer, unless the rules are surer. It can leave out half of "took 100 and paid 50",
 * and it sometimes misreads Hindi numbers: "do sau saath" is 260, not 270.
 * @param own reads the sentence with the rules, only asked for when there is a doubt
 */
export async function checked(
  r: InterpretResponse, transcript: string, own: () => Promise<InterpretResponse>,
): Promise<InterpretResponse> {
  if (r.status === 'answer' || r.status === 'say' || r.status === 'needs_amount') return r
  // The assistant's amounts have already been checked, by the backend's copy of the same rules.
  if (r.lang && r.status !== 'unclear') return r
  if (r.status === 'unclear') {
    const mine = await own()
    return mine.status === 'unclear' ? r : mine
  }
  if (r.more || !r.action || r.action === 'cancel_last' || r.action === 'query_balance') return r
  const fixing = r.action === 'change_amount'
  const maybeTwo = !fixing && /[,;]|\s(aur|and|phir|then|और|फिर)\s/i.test(transcript)
  const amount = readAmount(transcript)
  if (!fixing && !maybeTwo && (amount === null || amount === r.amount)) return r
  const mine = await own()
  if (maybeTwo && 'more' in mine && mine.more) return mine
  const sameKind = mine.status === r.status && 'amount' in mine && mine.action === r.action
  return sameKind && mine.amount !== null && mine.amount !== r.amount ? mine : r
}

// ---------------------------------------------------------------- short answers

const PLACES = [
  list('first pehla pehle pehli पहला पहले पहली'),
  list('second doosra dusra doosre dusre doosri dusri दूसरा दूसरे दूसरी'),
  list('third teesra tisra teesre teesri तीसरा तीसरे तीसरी'),
]

/** How a word sounds, roughly, so "deri bala" is close to "dairy wala". */
const sound = (word: string) =>
  fold(latin(word)).replace(/a[iy]|ae/g, 'e').replace(/ee|y/g, 'i').replace(/oo/g, 'u').replace(/ph/g, 'f')
    .replace(/[wb]/g, 'v').replace(/([kgcjtdpb])h/g, '$1').replace(/(.)\1/g, '$1')

const oneApart = (a: string, b: string): boolean => {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (a[i] === b[i]) i++
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)
}

const MORE = list('more most higher highest bigger zyada jyada bada ज़्यादा ज्यादा बड़ा')
const LESS = list('less least lower lowest smaller kam chhota कम छोटा')

/** "The one with 1200", "zyada wala". Null when balances were not mentioned. */
function byBalance<T extends { balance?: number }>(candidates: T[], w: string[]): T[] | null {
  const known = candidates.filter((c) => c.balance !== undefined)
  if (known.length < 2) return null
  const said = figures(w).map((f) => f.value).filter((n) => n > 9)
  if (said.length) return known.filter((c) => said.includes(c.balance!))
  const more = has(w, MORE)
  if (more === has(w, LESS)) return null
  const sorted = [...known].sort((a, b) => (more ? b.balance! - a.balance! : a.balance! - b.balance!))
  return sorted[0]!.balance === sorted[1]!.balance ? [] : sorted.slice(0, 1)
}

/** The answer to "Which Ramesh?": a word from the description, what they owe, or first, second, third. */
export function readChoice(
  transcript: string, candidates: (CustomerRef & { description_hi?: string; balance?: number })[],
): ChooseResponse {
  const said = words(transcript)
  const owing = byBalance(candidates, said)
  if (owing) return owing.length === 1 ? { status: 'chosen', customer_id: owing[0]!.id } : { status: 'unclear' }
  const known = candidates.flatMap(about)
  const w = said.map((x) => (known.includes(x) ? x : known.find((k) => oneApart(sound(x), sound(k))) ?? x))
  const byWord = narrow(candidates, w)
  const place = PLACES.findIndex((p) => has(w, p))
  const picked = byWord.length === 1 ? byWord[0] : byWord.length === candidates.length ? candidates[place] : undefined
  return picked ? { status: 'chosen', customer_id: picked.id } : { status: 'unclear' }
}

const YES = list(`haan hahn yess han ha haa ji haanji theek thik sahi yes ok okay bilkul correct right sure yeah yep yup confirm confirmed done
  हां हा जी ठीक सही बिल्कुल यस ओके`)
const NO = list('nahi nahin nahii na mat galat ruko ruk cancel no wrong stop nope incorrect नहीं ना मत गलत रुको नो कैंसल कैंसिल')
const DO_IT = /\b(save|(kar|likh|save|add) (do|dijiye|lo|it)|kardo|likhdo|kar dena)\b|(कर|लिख) (दो|लो|दीजिए)|सेव/

/** Yes or no to "Shall I save it?". Unclear when it is not short and plain: a wrong yes would be saved. */
export function readYesNo(text: string, action: Action): YesNoResponse {
  const w = words(text)
  if (!w.length || w.length > 6) return { status: 'unclear' }
  // "Remove the last entry?" "Cancel it." means yes.
  const cancelling = action === 'cancel_last' && has(w, CANCEL)
  const no = w.some((x) => (NO.has(x) || NOT.has(x)) && !(cancelling && CANCEL.has(x)))
  const yes = has(w, YES)
  if (no) return { status: yes ? 'unclear' : 'no' }
  return { status: yes || cancelling || DO_IT.test(w.join(' ')) ? 'yes' : 'unclear' }
}

/** One-word amounts as speech recognition tends to write them. Only for the answer to "How much?". */
const SOUNDS_LIKE: Record<string, string> = {
  end: '10', tan: '10', thus: '10', thust: '10', vast: '10', duss: '10', dass: '10', den: '10', then: '10', dus: '10', does: '10', this: '10', dust: '10', bees: '20', tease: '30', tees: '30',
  pachas: '50', pachaas: '50', pachhas: '50', puchas: '50', puchaas: '50', poochaas: '50', pochas: '50', so: 'sau', saw: 'sau', sow: 'sau', sho: 'sau',
}
const ALL_OF_IT = list('poora poore puri poori pura sab sara saara saare all everything full पूरा पूरे पूरी सब सारा सारे')

/**
 * The answer to "How much?". "ten", "10 rupees", "das", "dedh sau", and also "10, 1, 0", which is how
 * a single "ten" is sometimes written down. 'all' is for "poora de diya". Null when it is no amount.
 */
export function readAmountAnswer(text: string): number | 'all' | null {
  let w = words(text)
  if (!w.length) return null
  if (w.length <= 3 && !figures(w).length) w = w.map((x) => SOUNDS_LIKE[x] ?? x)
  // Digits said or written one by one.
  const joined: string[] = []
  let run: string[] = []
  const flush = () => {
    if (run.length) joined.push(run[0] === '0' ? run.join('').replace(/^0+/, '') : run.join(''))
    run = []
  }
  for (const x of w) {
    if (/^\d$/.test(x)) run.push(x)
    else {
      flush()
      joined.push(x)
    }
  }
  flush()
  const said = [...new Set(figures(joined.filter(Boolean)).map((f) => f.value))]
  if (said.length === 1) return Number.isInteger(said[0]) && said[0]! >= 1 && said[0]! <= MAX_AMOUNT ? said[0]! : null
  return !said.length && w.length <= 5 && has(w, ALL_OF_IT) ? 'all' : null
}

const BACK = list('wapas vapas waapas wapis lauta lautaya lautaye back returned return वापस लौटा लौटाए लौटाया')
const KEEP = list('rakh rakho rakhlo rakhna agli agle baar next later keep kept jama credit रख रखो रखना अगली अगले बार जमा')

/** The answer to "Did you give 50 back?". A plain no is not enough to write the money down, so that is asked. */
export function readOverpay(text: string): 'yes' | 'back' | 'keep' | 'no' | null {
  const w = words(text)
  if (!w.length || w.length > 9) return null
  const no = w.some((x) => NO.has(x) || NOT.has(x))
  const back = has(w, BACK)
  if (has(w, KEEP)) return back && !no ? null : 'keep'
  if (no) return 'no'
  if (back) return 'back'
  return has(w, YES) || DO_IT.test(w.join(' ')) ? 'yes' : null
}
