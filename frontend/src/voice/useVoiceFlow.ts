import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, IS_MOCK, type ApiErrorKind } from '../api'
import { MicError, startRecording, stopPlayback, unlockAudio, type Clip, type MicErrorKind, type Recording } from '../audio'
import { languageOf, type Lang } from '../lib/lang'
import { readAmount, readChoice, readYesNo } from '../lib/read'
import { say } from '../lib/say'
import { normalizePhone, showPhone } from '../lib/phone'
import { rupees } from '../lib/format'
import { problems } from '../lib/problems'
import { errorKind, type SavedMark } from '../lib/shop'
import { spokenAs } from '../lib/sentences'
import { speech } from '../lib/speech'
import { mark, timeFrom } from '../lib/timing'
import type {
  Action, Candidate, ChoiceResponse, CustomerRef, EntryType, ExtraEntry, LedgerCustomer, SayResponse, TargetEntry, Turn,
} from '../lib/types'
import { streamClient } from './stream-client'

/** Whisper reads the whole clip. Set VITE_STT=transcribe to use only Amazon Transcribe. */
const WHISPER = import.meta.env.VITE_STT !== 'transcribe'

const MAX_RECORD_MS = 15_000
/** How long a silence ends a sentence, and an answer. */
const SENTENCE_QUIET_MS = 1_200
const ANSWER_QUIET_MS = 800
/** Live words can still change, so a yes has to stand this long before it counts. */
const SURE_MS = 450
/** How long to wait for the last live words. */
const LIVE_END_MS = 8_000
export const YESNO_MS = 4_000
export const CHOOSE_MS = 5_000
/** Long enough for the check mark to draw itself. The toast carries on after it. */
const SAVED_MS = 1_150
const VOICE_ANSWER_TRIES = 2
/** How much of the talk the assistant is reminded of, and for how long. */
const REMEMBERED = 4
const REMEMBERED_MS = 10 * 60_000
/** After this many questions in a row, the mic no longer opens by itself. */
const QUESTIONS_IN_A_ROW = 2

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
}

export interface NewDraft {
  action: EntryType
  name: string
  description: string
  /** As typed. It is checked before saving. */
  phone: string
  /** The card asks for a number, because none was spoken. */
  asking: boolean
  /** Why the number was refused. */
  wrong?: string
  amount: number
  note: string
  more: ExtraEntry[]
  requestId: string
  transcript: string
  lang: Lang
  text: string
  /** Set once the customer exists, so a retry never creates them twice. */
  createdId?: string
}

/** The spoken-answer step that runs alongside the buttons on a card. */
export type Listen = 'speaking' | 'listening' | 'thinking' | 'retry' | 'off'

export type FlowError = ApiErrorKind | MicErrorKind | 'unsure'

export type Phase =
  | { name: 'idle' }
  /** `ask` is the question the mic was opened for. */
  | { name: 'opening'; ask?: string }
  | { name: 'recording'; partial: string; ask?: string }
  | { name: 'transcribing' }
  | { name: 'interpreting'; transcript: string }
  | { name: 'confirming'; draft: Draft; listen: Listen }
  | { name: 'choosing'; choice: ChoiceResponse; lang: Lang; text: string; listen: Listen }
  | { name: 'confirming_new'; draft: NewDraft; listen: Listen }
  | { name: 'answering'; customer: CustomerRef; balance: number | null; text: string; transcript: string }
  | { name: 'saying'; said: SayResponse }
  | { name: 'unclear'; transcript: string }
  | { name: 'saving'; transcript: string }
  | { name: 'saved'; customer: CustomerRef; balance: number; entries: number }
  /** `unsaved` is who was shown as saved, before the save turned out to have failed. */
  | { name: 'error'; kind: FlowError; retry?: () => void; unsaved?: string }

type CardPhase = Extract<Phase, { listen: Listen }>

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const worded = (d: NewDraft): NewDraft => ({
  ...d, text: d.asking ? speech(d.lang).askPhone(d.name) : speech(d.lang).newCustomer(d.name, [d, ...d.more]),
})

/** Every entry in a draft, each with its customer. */
const linesOf = (d: Pick<Draft, 'action' | 'customer' | 'amount' | 'note' | 'more'>) => [
  { action: d.action as EntryType, customer: d.customer, amount: d.amount ?? 0, note: d.note },
  ...d.more.map((m) => ({ ...m, customer: m.customer ?? d.customer })),
]

/** The first customer in a draft who would have paid more than they owed, and by how much. */
function overpaid(d: Draft): { customer: CustomerRef; due: number; extra: number } | null {
  if (/\badvan[cs]e?\b|एडवांस|अडवांस/i.test(d.transcript)) return null
  const lines = [
    { customer: d.customer, after: d.balanceAfter, action: d.action, amount: d.amount ?? 0 },
    ...d.more.filter((m) => m.customer).map((m) => (
      { customer: m.customer!, after: m.balance_after ?? null, action: m.action as Action, amount: m.amount })),
  ]
  const over = lines.find((l) => l.after !== null && l.after < 0
    && (l.action === 'payment' || d.more.some((m) => m.action === 'payment')))
  if (!over) return null
  const due = over.action === 'payment' ? Math.max(0, over.after! + over.amount) : 0
  return { customer: over.customer, due, extra: -over.after! }
}

/** An entry in a few words, for the assistant's memory. */
function inWords(d: Draft): string {
  const at = (c: CustomerRef) => `${c.name} [${c.id}]`
  if (d.action === 'cancel_last') return `cancel the ${d.target?.type ?? 'entry'} of ${d.target?.amount ?? ''} for ${at(d.customer)}`
  if (d.action === 'change_amount') return `change the entry of ${d.target?.amount ?? ''} to ${d.amount} for ${at(d.customer)}`
  return linesOf(d).map((l) => `${l.action} ${l.amount}${l.note ? ` (${l.note})` : ''} for ${at(l.customer)}`).join('; ')
}

const signed = (action: Action, amount: number) => (action === 'payment' ? -amount : amount)

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const flowError = (cause: unknown): FlowError =>
  cause instanceof MicError ? cause.kind : errorKind(cause)

/** Live words from a microphone that is already open. `end` gives all of them, or nothing. */
function liveWords(mic: MediaStream, partial: (text: string) => void, final: (text: string) => void) {
  const opening = streamClient()?.then((s) => s.startStream(partial, final, mic))
  opening?.catch(() => {})
  const all = async () => (await (await opening)?.()) ?? ''
  return { end: () => Promise.race([all().catch(() => ''), pause(LIVE_END_MS).then(() => '')]) }
}
type Live = ReturnType<typeof liveWords>

interface Heard {
  text: string
  /** What Whisper heard it in, if it was Whisper. */
  language: string
}

/** Whisper first. Without it, the live words. Without those, the slower Transcribe job. */
async function wordsOf(clip: Clip, live: Live, hint?: string): Promise<Heard> {
  const heardLive = live.end()
  const spoke = clip.spoke || IS_MOCK
  let asked = false
  if (WHISPER && spoke) {
    try {
      const { transcript, language } = await api.whisper(clip.blob, clip.ext, hint)
      mark('words from Whisper')
      if (transcript) return { text: transcript, language }
      asked = true
    } catch {
      // Busy, or not there. The same clip goes the other way.
    }
  }
  const text = await heardLive
  if (text || asked || !spoke) {
    mark('live words')
    return { text, language: '' }
  }
  const { upload_url, s3_key } = await api.getUploadUrl(clip.ext)
  await api.uploadAudio(upload_url, clip.blob)
  const { job_name } = await api.startTranscribe(s3_key)
  const slow = await api.pollTranscript(job_name)
  mark('words from a Transcribe job')
  return { text: slow, language: '' }
}

/**
 * The voice screen's state machine. Every start, tap or cancel opens a new "run"; anything
 * still waiting on an older run sees that it is stale and does nothing. That is what lets a
 * tap and a spoken answer race safely: whichever comes first wins.
 */
export function useVoiceFlow(
  onSaved: (mark: SavedMark) => void,
  customers: LedgerCustomer[],
  /** A save failed after the shopkeeper had already moved on. */
  onLost: (name: string, kind: FlowError) => void,
) {
  const [phase, setPhaseState] = useState<Phase>({ name: 'idle' })
  const phaseRef = useRef<Phase>(phase)
  const run = useRef(0)
  const recording = useRef<Recording | undefined>(undefined)
  const everyone = useRef(customers)
  useEffect(() => {
    everyone.current = customers
  }, [customers])

  const actions = useMemo(() => {
    const setPhase = (next: Phase) => {
      phaseRef.current = next
      setPhaseState(next)
    }
    const alive = (id: number) => run.current === id
    const lookUp = (customerId: string) => everyone.current.find((c) => c.customer_id === customerId)
    /** How a customer is called aloud. Their Hindi name is used in a Hindi sentence. */
    const called = (customer: CustomerRef, lang: Lang) => {
      const c = spokenAs(customer, everyone.current)
      const known = lang === 'hi' ? lookUp(customer.id) : undefined
      return known ? { ...c, name: known.name_hi || c.name, description: c.description && (known.description_hi || c.description) } : c
    }

    /** The last few turns of this talk. */
    let memory: (Turn & { at: number })[] = []
    const remember = (said: string, did: string) => {
      const turn = { said, did, at: Date.now() }
      memory = [...memory.filter((t) => Date.now() - t.at < REMEMBERED_MS), turn].slice(-REMEMBERED)
      return turn
    }
    /** What became of the last proposal: it was saved, or it was turned down. */
    const settle = (did: string) => {
      const last = memory.at(-1)
      if (last?.did.startsWith('WAITING')) last.did = did
      return last
    }
    const questionsInARow = () => {
      const back = [...memory].reverse().findIndex((t) => !t.did.startsWith('ASKED'))
      return back < 0 ? memory.length : back
    }
    /** For when nothing was understood. */
    let lastLang: Lang = 'en'
    const begin = () => {
      run.current += 1
      recording.current?.stop()
      recording.current = undefined
      stopPlayback()
      return run.current
    }
    const cancel = () => {
      const p = phaseRef.current
      if (p.name === 'confirming') settle(`NOT SAVED, the shopkeeper said no: ${inWords(p.draft)}`)
      else if (p.name === 'confirming_new' || p.name === 'choosing') settle('NOT SAVED, the shopkeeper said no')
      begin()
      setPhase({ name: 'idle' })
    }
    const fail = (id: number, kind: FlowError, retry?: () => void) => {
      if (alive(id)) setPhase({ name: 'error', kind, retry })
    }
    const setListen = (id: number, listen: Listen) => {
      const p = phaseRef.current
      if (alive(id) && 'listen' in p) setPhase({ ...p, listen })
    }

    /** The words a draft is read back with. */
    const spoken = (d: Draft) => {
      const lines = linesOf(d).map((line) => ({ ...line, customer: called(line.customer, d.lang) }))
      const over = overpaid(d)
      if (over && lines.length === 1) return speech(d.lang).advance(called(over.customer, d.lang), over.due, over.extra)
      return lines.length > 1 ? speech(d.lang).readbackAll(lines)
        : speech(d.lang).readback({ ...d, customer: called(d.customer, d.lang) })
    }
    /** Says so on the card when more is paid than was due. */
    const noticed = (d: Draft): Draft => {
      const over = overpaid(d)
      const notice = over ? `${over.customer.name} ${over.due ? `owes only ${rupees(over.due)}` : 'owes nothing'}. ${rupees(over.extra)} will be kept as advance.` : undefined
      return { ...d, notice }
    }

    /** Opens the mic. Recording ends by itself at a silence, at `ms`, or when a new run begins. */
    const open = async (
      id: number, ms: number, quietMs: number, partial: (text: string) => void, final = partial,
    ) => {
      const rec = await startRecording(ms, quietMs)
      const live = liveWords(rec.mic, partial, final)
      if (!alive(id)) {
        rec.stop()
        void live.end()
        return null
      }
      recording.current = rec
      return { rec, live }
    }

    /**
     * Listens for a spoken answer. Failures here are quiet: the buttons always still work.
     * @param plain what to do about these words, if the app can tell by itself
     * @param ask the same, but with the AI
     */
    const listenFor = async (
      id: number, ms: number, plain: (heard: string) => (() => void) | null,
      ask: (heard: Heard) => Promise<(() => void) | null>, hint?: string,
    ) => {
      let sure: ReturnType<typeof setTimeout> | undefined
      const act = (go: () => void) => {
        clearTimeout(sure)
        if (!alive(id)) return
        mark('answer understood')
        go()
      }
      const show = (heard: string) => {
        clearTimeout(sure)
        const go = alive(id) && plain(heard)
        if (go) sure = setTimeout(() => act(go), SURE_MS)
      }
      try {
        for (let attempt = 0; attempt < VOICE_ANSWER_TRIES; attempt++) {
          const mic = await open(id, ms, ANSWER_QUIET_MS, show)
          if (!mic) return
          setListen(id, 'listening')
          const clip = await mic.rec.done
          if (!alive(id)) return void mic.live.end()
          timeFrom('answer: mic stopped')
          setListen(id, 'thinking')
          const heard = await wordsOf(clip, mic.live, hint)
          if (!alive(id)) return
          const go = plain(heard.text) ?? (heard.text.trim() ? await ask(heard) : null)
          if (go) return act(go)
          if (!alive(id)) return
          setListen(id, 'retry')
          await pause(1200)
          if (!alive(id)) return
        }
      } catch {
        // Keep the card, drop the voice step.
      }
      setListen(id, 'off')
    }

    const listenYesNo = (id: number, card: Exclude<CardPhase, { name: 'choosing' }>) => {
      const { draft } = card
      const { action } = draft
      const onCard = [draft.amount, ...draft.more.map((m) => m.amount), 'target' in draft ? draft.target?.amount : null]
      /** "No, make it 70" is a correction, not a plain no. */
      const corrects = (heard: string) => {
        const amount = readAmount(heard)
        return amount !== null && !onCard.includes(amount)
      }
      const then = (status: 'yes' | 'no' | 'unclear') => (status === 'yes' ? accept : status === 'no' ? cancel : null)
      return listenFor(
        id, YESNO_MS, (heard) => (corrects(heard) ? null : then(readYesNo(heard, action).status)),
        async (heard) => {
          if (corrects(heard.text)) {
            return () => {
              const next = begin()
              understand(next, heard, true, card).catch(() => {
                if (alive(next)) setPhase({ ...card, listen: 'off' })
              })
            }
          }
          return then((await api.interpretYesNo(heard.text)).status)
        },
      )
    }

    const listenChoice = (id: number, choice: ChoiceResponse) => {
      const refs = choice.candidates.map(({ id: cid, name, description }) => (
        { id: cid, name, description, balance: lookUp(cid)?.balance }))
      const known = refs.map((c) => ({ ...c, description_hi: lookUp(c.id)?.description_hi }))
      const then = (r: ReturnType<typeof readChoice>) => {
        const picked = r.status === 'chosen' && choice.candidates.find((c) => c.id === r.customer_id)
        return picked ? () => pick(picked, true) : null
      }
      return listenFor(
        id, CHOOSE_MS, (heard) => then(readChoice(heard, known)),
        async (heard) => then(await api.interpretChoice(heard.text, refs)),
        refs.map((c) => `${c.name}, ${c.description}`).join('. '),
      )
    }

    const answerByVoice = (id: number, card: CardPhase) =>
      card.name === 'choosing' ? listenChoice(id, card.choice) : listenYesNo(id, card)

    /** Shows a card, reads it aloud, then listens (only if the shopkeeper was speaking). */
    const present = async (id: number, card: CardPhase, byVoice: boolean) => {
      setPhase(card)
      mark('card shown')
      if (card.name === 'choosing') {
        await say(card.text, () => alive(id), undefined, card.lang)
      } else {
        const { draft, name } = card
        const first = name === 'confirming' ? called(draft.customer, draft.lang).name : draft.name
        await say(draft.text, () => alive(id), first, draft.lang)
      }
      if (!alive(id)) return
      // A phone number is typed, so there is no yes or no to listen for.
      if (byVoice && !(card.name === 'confirming_new' && card.draft.asking)) await answerByVoice(id, card)
      else setListen(id, 'off')
    }

    const showAnswer = async (
      id: number,
      answer: Omit<Extract<Phase, { name: 'answering' }>, 'name'>,
      lang: Lang,
    ) => {
      setPhase({ name: 'answering', ...answer })
      await say(answer.text, () => alive(id), called(answer.customer, lang).name, lang)
    }

    /** Shows and says a question or an answer. After a question, the mic opens again for the reply. */
    const tell = async (id: number, said: SayResponse, reply: string, lang: Lang, byVoice: boolean) => {
      const again = byVoice && said.listen && questionsInARow() <= QUESTIONS_IN_A_ROW
      setPhase({ name: 'saying', said })
      mark('card shown')
      await say(reply, () => alive(id), undefined, lang)
      if (!again || !alive(id)) return
      const next = begin()
      setPhase({ name: 'opening', ask: said.text })
      await hearSentence(next, said.text).catch(() => {
        // The question stays on the screen, with its buttons.
        if (alive(next)) setPhase({ name: 'saying', said })
      })
    }

    /** @param card what was on the screen, when this corrects it. It comes back if nothing is understood. */
    const understand = async (id: number, heard: Heard, byVoice: boolean, card?: CardPhase) => {
      const { text: transcript, language } = heard
      if (!transcript.trim()) {
        setPhase({ name: 'unclear', transcript })
        if (byVoice) await say(speech(lastLang).unclear, () => alive(id), undefined, lastLang)
        return
      }
      setPhase({ name: 'interpreting', transcript })
      const r = await api.interpret(transcript, {
        customers: everyone.current, language, history: memory.map(({ said, did }) => ({ said, did })),
      })
      mark('understood')
      if (!alive(id)) return
      const lang = r.lang ?? languageOf(transcript, language)
      lastLang = lang
      if (card && r.status === 'unclear') {
        setPhase({ ...card, listen: 'off' })
        return
      }
      settle('NOT SAVED, corrected in the next turn')
      switch (r.status) {
        case 'ready': {
          const draft = noticed({
            action: r.action, customer: r.customer, amount: r.amount, note: r.note, transcript: r.transcript,
            target: r.target_entry, balanceAfter: r.balance_after, more: r.more ?? [], requestId: newId(), lang, text: '',
          })
          remember(transcript, `WAITING FOR YES: ${inWords(draft)}`)
          draft.text = r.reply && !draft.notice ? r.reply : spoken(draft)
          return present(id, { name: 'confirming', draft, listen: 'speaking' }, byVoice)
        }
        case 'needs_choice':
          {
          const text = r.reply ?? speech(lang).whichOne(
            called(r.candidates[0]!, lang).name, r.candidates.map((c) => called(c, lang).description || c.description))
          const what = `${r.action} ${r.amount ?? ''}${r.note ? ` (${r.note})` : ''}`
          remember(transcript, `ASKED: "${text}" for ${what}, one of ${r.candidates.map((c) => `${c.description} [${c.id}]`).join(' or ')}`)
          return present(id, { name: 'choosing', choice: r, lang, text, listen: 'speaking' }, byVoice)
        }
        case 'needs_new_customer': {
          const spoken = normalizePhone(r.new_customer_phone ?? '')
          const draft = worded({
            action: r.action, name: r.new_customer_name, description: r.new_customer_description ?? '',
            phone: spoken ? showPhone(spoken) : '', asking: !spoken,
            amount: r.amount, note: r.note, more: r.more ?? [], requestId: newId(), transcript: r.transcript, lang, text: '',
          })
          remember(transcript, `WAITING FOR YES: ${r.action} ${r.amount} for a new customer, ${r.new_customer_name}`)
          return present(id, { name: 'confirming_new', draft, listen: 'speaking' }, byVoice)
        }
        case 'answer':
          remember(transcript, `ANSWERED: ${r.customer.name} [${r.customer.id}] owes ${r.balance}`)
          return showAnswer(id, {
            customer: r.customer, balance: r.balance, transcript: r.transcript,
            text: r.reply ?? speech(lang).owes(called(r.customer, lang), r.balance),
          }, lang)
        case 'say':
          remember(transcript, `${r.listen ? 'ASKED' : 'ANSWERED'}: "${r.text}"`)
          return tell(id, r, r.reply ?? r.text, lang, byVoice)
        case 'unclear': {
          setPhase({ name: 'unclear', transcript: r.transcript })
          await say(speech(lang).unclear, () => alive(id), undefined, lang)
        }
      }
    }

    const submitText = (text: string) => {
      const id = begin()
      unlockAudio()
      understand(id, { text, language: '' }, false).catch((cause: unknown) => fail(id, flowError(cause), () => submitText(text)))
    }

    const hearSentence = async (id: number, ask?: string) => {
      let quiet: ReturnType<typeof setTimeout> | undefined
      const show = (partial: string) => {
        clearTimeout(quiet)
        if (alive(id) && phaseRef.current.name === 'recording') setPhase({ name: 'recording', partial, ask })
      }
      const mic = await open(id, MAX_RECORD_MS, SENTENCE_QUIET_MS, show, (text) => {
        show(text)
        // In a noisy shop the recorder may never hear a silence, but the live words do stop.
        quiet = setTimeout(() => mic?.rec.stop(), SENTENCE_QUIET_MS)
      })
      if (!mic) return
      setPhase({ name: 'recording', partial: '', ask })
      const clip = await mic.rec.done
      clearTimeout(quiet)
      if (!alive(id)) return void mic.live.end()
      timeFrom('mic stopped')
      setPhase({ name: 'transcribing' })
      const heard = await wordsOf(clip, mic.live)
      if (alive(id)) await understand(id, heard, true)
    }

    const startMic = () => {
      const id = begin()
      unlockAudio()
      setPhase({ name: 'opening' })
      hearSentence(id).catch((cause: unknown) => {
        const kind = flowError(cause)
        fail(id, kind, kind === 'mic_missing' ? undefined : startMic)
      })
    }

    const stopMic = () => {
      if (recording.current) recording.current.stop()
      else cancel()
    }

    const pick = (c: Candidate, byVoice = false) => {
      const p = phaseRef.current
      if (p.name !== 'choosing') return
      const id = begin()
      const { choice, lang } = p
      const { action, note, transcript } = choice
      const amount = c.amount ?? choice.amount
      const customer = { id: c.id, name: c.name, description: c.description }
      if (action === 'query_balance') {
        const balance = lookUp(c.id)?.balance ?? null
        remember(`(chose ${c.name}, ${c.description})`, `ANSWERED: ${c.name} [${c.id}] owes ${balance ?? 'unknown'}`)
        void showAnswer(id, {
          customer, balance, transcript, text: balance === null ? c.confirm_text : speech(lang).owes(called(customer, lang), balance),
        }, lang)
        return
      }
      const draft = noticed({
        action, customer, amount, note, transcript,
        target: c.target_entry ?? null, balanceAfter: c.balance_after ?? null,
        more: choice.more ?? [], requestId: newId(), lang, text: '',
      })
      remember(`(chose ${c.name}, ${c.description})`, `WAITING FOR YES: ${inWords(draft)}`)
      draft.text = spoken(draft)
      void present(id, { name: 'confirming', draft, listen: 'speaking' }, byVoice)
    }

    const send = (d: Draft) => {
      if (d.more.length) {
        return api.saveEntries({
          entries: linesOf(d).map(({ action, customer, amount, note }) => ({ action, customer_id: customer.id, amount, note })),
          transcript: d.transcript, request_id: d.requestId,
        })
      }
      return api.saveEntry({
        action: d.action,
        customer_id: d.customer.id,
        ...(d.amount === null ? {} : { amount: d.amount }),
        note: d.note,
        transcript: d.transcript,
        request_id: d.requestId,
        ...(d.target ? { entry_id: d.target.entry_id } : {}),
      })
    }

    /**
     * When the new balance is already known, it shows "Saved" at once and the save finishes behind it.
     * A save that fails takes that back, and is never sent again by itself.
     * @param first said before the result
     */
    const saveDraft = async (id: number, draft: Draft, first = '') => {
      timeFrom('confirmed')
      const people = new Set(linesOf(draft).map((line) => line.customer.id))
      const turn = settle(`SAVED: ${inWords(draft)}`) ?? remember(draft.transcript, `SAVED: ${inWords(draft)}`)
      const show = (balance: number) => {
        setPhase({ name: 'saved', customer: draft.customer, balance, entries: draft.more.length + 1 })
        mark('shown as saved')
        const done = people.size > 1 ? speech(draft.lang).allSaved : speech(draft.lang).savedNow(called(draft.customer, draft.lang), balance)
        void say(`${first}${done}`, () => alive(id) && phaseRef.current.name !== 'error',
          called(draft.customer, draft.lang).name, draft.lang)
      }
      const saving = send(draft).then((saved) => {
        mark('saved by the server')
        // Tell the ledger even if the shopkeeper has already started the next sentence.
        onSaved({ customerId: draft.customer.id, entryId: saved.entry_id })
        return saved
      })
      saving.catch(() => {
        turn.did = `NOT SAVED, the save failed: ${inWords(draft)}`
      })
      if (draft.balanceAfter === null) {
        const { balance } = await saving
        if (!alive(id)) return
        show(balance)
      } else {
        show(draft.balanceAfter)
        saving.catch((cause: unknown) => {
          const kind = saveError(cause)
          if (!alive(id)) return onLost(draft.customer.name, kind)
          stopPlayback()
          setPhase({
            name: 'error', kind, unsaved: draft.customer.name,
            retry: kind === 'unsure' ? undefined : () => write(draft.transcript, (next) => saveDraft(next, draft)),
          })
        })
      }
      await pause(SAVED_MS)
      if (alive(id) && phaseRef.current.name === 'saved') setPhase({ name: 'idle' })
    }

    const saveNew = async (id: number, draft: NewDraft) => {
      let customer: CustomerRef = { id: draft.createdId ?? '', name: draft.name.trim(), description: draft.description.trim() }
      const entry = {
        action: draft.action, amount: draft.amount, note: draft.note, transcript: draft.transcript, target: null,
        more: draft.more, requestId: draft.requestId, lang: draft.lang,
      }
      const net = [draft, ...draft.more].reduce((sum, e) => sum + signed(e.action, e.amount), 0)
      let known = false
      if (!draft.createdId) {
        const phone = normalizePhone(draft.phone)
        const made = await api.createCustomer({
          name: customer.name, name_hi: customer.name, description: customer.description, ...(phone ? { phone } : {}),
        }).catch((cause: unknown) => {
          if (errorKind(cause) !== 'phone') throw cause
          // Back to the card, so the number can be corrected.
          if (alive(id)) setPhase({ name: 'confirming_new', listen: 'off', draft: { ...draft, wrong: problems.phone } })
          return null
        })
        if (!made) return
        customer.id = made.customer_id
        if (made.existing) {
          known = true
          const theirs = lookUp(made.customer_id)
          const asked = customer.name
          customer = { id: made.customer_id, name: made.name, description: theirs?.description ?? '' }
          // The number belongs to someone with another name. Never write to their khata without asking.
          const first = (name: string) => name.trim().toLowerCase().split(/\s+/)[0]
          if (first(asked) !== first(made.name)) {
            if (!alive(id)) return
            const notice = `This number is already saved for ${made.name}.`
            return present(id, {
              name: 'confirming', listen: 'speaking',
              draft: {
                ...entry, customer, notice, balanceAfter: theirs ? theirs.balance + net : null,
                text: speech(draft.lang).saveToOwner(made.name, draft.amount),
              },
            }, false)
          }
        }
        draft.createdId = made.customer_id
      }
      await saveDraft(
        id, { ...entry, customer, balanceAfter: known ? null : net, text: draft.text },
        known ? `${speech(draft.lang).already(customer.name)} ` : '',
      )
    }

    /** A lost reply may still have been saved. */
    const saveError = (cause: unknown): FlowError => {
      const kind = flowError(cause)
      return kind === 'timeout' || kind === 'offline' ? 'unsure' : kind
    }

    const write = (transcript: string, job: (id: number) => Promise<void>) => {
      const id = begin()
      setPhase({ name: 'saving', transcript })
      job(id).catch((cause: unknown) => {
        const kind = saveError(cause)
        // Never offer a blind retry for a save that may have gone through.
        fail(id, kind, kind === 'unsure' ? undefined : () => write(transcript, job))
      })
    }

    const accept = () => {
      const p = phaseRef.current
      if (p.name === 'confirming') write(p.draft.transcript, (id) => saveDraft(id, p.draft))
      if (p.name === 'confirming_new') write(p.draft.transcript, (id) => saveNew(id, p.draft))
    }

    /** Stops the voice step but keeps the card, for when the shopkeeper starts using their hands. */
    const hold = () => {
      const p = phaseRef.current
      if (!('listen' in p) || p.listen === 'off') return
      begin()
      setPhase({ ...p, listen: 'off' })
    }
    /** @param at which entry of the draft: 0 is the first, 1 is `more[0]` */
    const revise = (action: Action, amount: number, at = 0) => {
      const p = phaseRef.current
      if (p.name !== 'confirming') return
      hold()
      const { draft } = p
      const type = (a: Action) => (a === 'change_amount' ? (draft.target?.type ?? 'credit') : a)
      const old = at ? draft.more[at - 1] : draft
      if (!old) return
      const change = signed(type(action), amount) - signed(type(old.action), old.amount ?? 0)
      const owner = (old === draft ? draft.customer : (old as ExtraEntry).customer ?? draft.customer).id
      // Every running balance of this customer from here on moves along. With one customer it is all in the first.
      const moves = (i: number, id: string) => id === owner && i >= at
      const shared = draft.more.every((m) => !m.customer)
      const next = noticed({
        ...draft,
        ...(at ? {} : { action, amount }),
        balanceAfter: draft.balanceAfter !== null && (shared || moves(0, draft.customer.id))
          ? draft.balanceAfter + change : draft.balanceAfter,
        more: draft.more.map((m, i) => ({
          ...m,
          ...(at === i + 1 ? { action: action as EntryType, amount } : {}),
          ...(m.customer && m.balance_after != null && moves(i + 1, m.customer.id)
            ? { balance_after: m.balance_after + change } : {}),
        })),
      })
      settle(`WAITING FOR YES: ${inWords(next)}`)
      setPhase({ name: 'confirming', listen: 'off', draft: { ...next, text: spoken(next) } })
    }
    /** Changes what is written on the new customer card. */
    const fill = (changes: Partial<Pick<NewDraft, 'name' | 'description' | 'phone'>>) => {
      if (phaseRef.current.name !== 'confirming_new') return
      hold()
      const p = phaseRef.current
      if (p.name === 'confirming_new') setPhase({ ...p, listen: 'off', draft: worded({ ...p.draft, ...changes, wrong: undefined }) })
    }

    const withCard = (next: (id: number, card: CardPhase) => Promise<void>) => {
      const p = phaseRef.current
      if (!('listen' in p)) return
      const id = begin()
      unlockAudio()
      void next(id, p)
    }
    const replay = () => withCard((id, card) => present(id, { ...card, listen: 'speaking' }, false))
    const answer = () => withCard((id, card) => answerByVoice(id, card))

    return { startMic, stopMic, submitText, pick, accept, cancel, replay, answer, hold, revise, fill }
  }, [onSaved, onLost])

  useEffect(
    () => () => {
      run.current += 1
      recording.current?.stop()
      stopPlayback()
    },
    [],
  )

  /** Leaving the screen closes the mic, but a save already under way is allowed to finish. */
  const leave = useCallback(() => {
    if (phaseRef.current.name !== 'saving') actions.cancel()
  }, [actions])

  return { phase, leave, ...actions }
}

export type VoiceFlow = ReturnType<typeof useVoiceFlow>
