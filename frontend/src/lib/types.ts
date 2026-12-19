import type { Lang } from './lang'

/** Shapes from the "Shared contract" section of the master roadmap. Money is whole rupees. */

export type EntryType = 'credit' | 'payment'
export type Action = EntryType | 'change_amount' | 'cancel_last'

export interface CustomerRef {
  id: string
  name: string
  description: string
}

export interface TargetEntry {
  entry_id: string
  type: EntryType
  amount: number
  ts: string
}

export interface Candidate extends CustomerRef {
  /** Only when it differs per person: "Ramesh paid everything" is another amount for each Ramesh. */
  amount?: number
  confirm_text: string
  target_entry?: TargetEntry | null
  balance_after?: number | null
}

/** Another entry from the same sentence: "took 100 and paid 50". Saved together with the first. */
export interface ExtraEntry {
  action: EntryType
  amount: number
  note: string
  /** Only when it is for someone else than the first entry. */
  customer?: CustomerRef
  balance_after?: number | null
}

export interface ReadyResponse {
  status: 'ready'
  action: Action
  customer: CustomerRef
  amount: number | null
  note: string
  target_entry: TargetEntry | null
  balance_after: number | null
  readback_text: string
  transcript: string
  more?: ExtraEntry[]
}

export interface ChoiceResponse {
  status: 'needs_choice'
  action: Action | 'query_balance'
  amount: number | null
  note: string
  question_text: string
  candidates: Candidate[]
  transcript: string
  more?: ExtraEntry[]
}

export interface NewCustomerResponse {
  status: 'needs_new_customer'
  action: EntryType
  new_customer_name: string
  new_customer_description?: string | null
  /** +91XXXXXXXXXX, only if it was spoken. */
  new_customer_phone?: string | null
  amount: number
  note: string
  readback_text: string
  transcript: string
  more?: ExtraEntry[]
}

/** Everything is known but the amount. The app asks for it and reads the answer by itself. */
export interface AmountResponse {
  status: 'needs_amount'
  action: EntryType
  /** Null for a new customer, who then has a `new_customer_name`. */
  customer: CustomerRef | null
  new_customer_name?: string | null
  new_customer_description?: string | null
  note: string
  /** The question in English, for the screen. */
  text: string
  transcript: string
}

export interface AnswerResponse {
  status: 'answer'
  customer: CustomerRef
  balance: number
  readback_text: string
  transcript: string
}

export interface UnclearResponse {
  status: 'unclear'
  readback_text: string
  transcript: string
}

/** A short question back, or the answer to a general question. Nothing to save. */
export interface SayResponse {
  status: 'say'
  /** In English, for the screen. */
  text: string
  /** The shopkeeper is expected to answer. */
  listen: boolean
  transcript: string
}

/** What the assistant adds to any answer. Missing from the rules in `read.ts` and from an older backend. */
interface Voiced {
  /** The language to answer in. */
  lang?: Lang
  /** What to say aloud. Only there when it says the same as the card. */
  reply?: string
}

export type InterpretResponse = Voiced & (
  | ReadyResponse
  | ChoiceResponse
  | NewCustomerResponse
  | AmountResponse
  | AnswerResponse
  | SayResponse
  | UnclearResponse
)

/** One earlier turn of this talk, so "and 50 more for milk" can be understood. */
export interface Turn {
  said: string
  did: string
}

export interface Context {
  customers: LedgerCustomer[]
  history: Turn[]
  /** What the speech recognition heard the sentence in. Empty when it was typed. */
  language: string
  /** Who "he" or "usne" is. */
  focus?: string
}

/** The question being answered. Each has its own words to listen for. */
export type Expect = 'yes_no' | 'amount' | 'customer_choice' | 'overpay_choice'

export type ChooseResponse = { status: 'chosen'; customer_id: string } | { status: 'unclear' }
export type YesNoResponse = { status: 'yes' | 'no' | 'unclear' }

export interface LedgerCustomer {
  customer_id: string
  name: string
  name_hi: string
  description: string
  description_hi: string
  /** +91XXXXXXXXXX. Missing altogether while the backend does not send phone numbers back. */
  phone?: string | null
  balance: number
  last_entry_ts: string | null
  days_since_last_entry: number
  overdue: boolean
}

export interface Ledger {
  customers: LedgerCustomer[]
  total_due: number
}

export interface Entry {
  entry_id: string
  ts: string
  type: EntryType
  amount: number
  note: string
  voided: boolean
  voided_reason?: string | null
}

export interface Reminder {
  customer_id: string
  name: string
  balance: number
  days_since_last_entry: number
  message_hi: string
  whatsapp_url: string
}

export interface Summary {
  date: string
  total_credit: number
  total_paid: number
  entries_count: number
  total_due: number
  top_dues: { name: string; balance: number }[]
  text_hi: string
}

export interface SaveEntryBody {
  action: Action
  customer_id: string
  amount?: number
  note?: string
  transcript: string
  entry_id?: string
  /** The same for every try of one save, so the backend never writes it twice. */
  request_id?: string
}

/** Several credits and payments from one sentence. All of them are saved, or none. */
export interface SaveEntriesBody {
  entries: { action: EntryType; customer_id: string; amount: number; note: string }[]
  transcript: string
  request_id: string
}

export interface SaveEntryResponse {
  ok: true
  entry_id: string
  balance: number
}

export interface CreateCustomerBody {
  name: string
  name_hi: string
  description: string
  phone?: string
}

export interface CreateCustomerResponse {
  customer_id: string
  name: string
  /** True when this phone number was already in the khata. The id is then that customer's. */
  existing?: boolean
}

export interface SpeakResponse {
  audio_base64: string
  content_type: string
}

/** Everything the app can ask the backend for. `api.ts` and `mock.ts` both implement it. */
export interface Backend {
  getUploadUrl(ext: string): Promise<{ upload_url: string; s3_key: string }>
  uploadAudio(url: string, blob: Blob): Promise<void>
  startTranscribe(s3Key: string): Promise<{ job_name: string }>
  pollTranscript(job: string): Promise<string>
  /**
   * @param expect which question this answers, if it is an answer
   * @param hint words to expect, when they differ each time
   */
  whisper(clip: Blob, ext: string, expect?: Expect, hint?: string): Promise<{ transcript: string; language: string }>
  interpret(transcript: string, context?: Context): Promise<InterpretResponse>
  interpretChoice(transcript: string, candidates: (CustomerRef & { balance?: number })[]): Promise<ChooseResponse>
  interpretYesNo(transcript: string): Promise<YesNoResponse>
  /** @param name whose name to pause after, if the sentence has one */
  speak(text: string, name?: string, lang?: Lang): Promise<SpeakResponse>
  saveEntry(body: SaveEntryBody): Promise<SaveEntryResponse>
  saveEntries(body: SaveEntriesBody): Promise<SaveEntryResponse>
  createCustomer(body: CreateCustomerBody): Promise<CreateCustomerResponse>
  setPhone(customerId: string, phone: string): Promise<{ customer_id: string; phone: string }>
  getLedger(): Promise<Ledger>
  getEntries(customerId: string): Promise<{ entries: Entry[] }>
  getReminders(): Promise<{ reminders: Reminder[] }>
  refreshReminders(): Promise<{ reminders: Reminder[] }>
  getSummary(): Promise<Summary>
  refreshSummary(): Promise<Summary>
  resetDemo(): Promise<{ ok: true }>
}
