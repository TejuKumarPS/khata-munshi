import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, IS_MOCK, type ApiErrorKind } from '../api'
import { MicError, startRecording, stopPlayback, unlockAudio, type Clip, type MicErrorKind, type Recording } from '../audio'
import { inWords, linesOf, overpaid, signed, withoutExtra, type Draft, type Over } from '../lib/draft'
import { languageOf, type Lang } from '../lib/lang'
import { readAmount, readAmountAnswer, readChoice, readOverpay, readYesNo } from '../lib/read'
import { prepare, say } from '../lib/say'
import { normalizePhone, showPhone } from '../lib/phone'
import { problems } from '../lib/problems'
import { errorKind, type SavedMark } from '../lib/shop'
import { nextTurn, spokenAs } from '../lib/sentences'
import { speech } from '../lib/speech'
import { mark, timeFrom } from '../lib/timing'
import type {
  Action, Candidate, ChoiceResponse, CustomerRef, EntryType, Expect, ExtraEntry, LedgerCustomer, SayResponse, Turn,
} from '../lib/types'
import { streamClient } from './stream-client'

/** Whisper reads the whole clip. Set VITE_STT=transcribe to use only Amazon Transcribe. */
const WHISPER = import.meta.env.VITE_STT !== 'transcribe'

const MAX_RECORD_MS = 15_000
/** How long a silence ends a sentence, and an answer. */
const SENTENCE_QUIET_MS = 1_200
const ANSWER_QUIET_MS = 650
/** An answer can be one short word, like "das". */
const ANSWER_WORD_MS = 80
/** Live words can still change, so a yes has to stand this long before it counts. */
const SURE_MS = 450
/** How long to wait for the last live words. */
const LIVE_END_MS = 8_000
/** The longest the mic stays open for an answer. */
export const ANSWER_MS = 4_000
/** Long enough for the check mark to draw itself. The toast carries on after it. */
const SAVED_MS = 1_150
const VOICE_ANSWER_TRIES = 2
/** How much of the talk the assistant is reminded of, and for how long. */
const REMEMBERED = 4
const REMEMBERED_MS = 10 * 60_000
/** After this many questions in a row, the mic no longer opens by itself. */
const QUESTIONS_IN_A_ROW = 2
/** How long "he" and "usne" still mean the same customer. */
const FOCUS_MS = 2 * 60_000
/** Longer than this is a new sentence, not the answer to a question. */
const ANSWER_WORDS = 5

/** An entry that is only missing its amount. */
export interface Need {
  action: EntryType
  customer: CustomerRef | null
  newName: string
  newAbout: string
  note: string
  transcript: string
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
/** `tap` is after two answers that were not understood: the buttons are then pointed out. */
export type Listen = 'speaking' | 'listening' | 'thinking' | 'retry' | 'tap' | 'off'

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
  | { name: 'asking_amount'; need: Need; lang: Lang; title: string; text: string; listen: Listen }
  /** `asked` is the question now open: did you give it back, or shall I keep it. */
  | { name: 'overpaid'; draft: Draft; over: Over; asked: 'back' | 'keep'; title: string; text: string; listen: Listen }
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
async function wordsOf(clip: Clip, live: Live, expect?: Expect, hint?: string): Promise<Heard> {
  const heardLive = live.end()
  const spoke = clip.spoke || IS_MOCK
  let asked = false
  if (WHISPER && spoke) {
    try {
      const { transcript, language } = await api.whisper(clip.blob, clip.ext, expect, hint)
      mark('words from Whisper')
      if (transcript) return { text: transcript, language }
      asked = true
    } catch {
      // Busy, or not there. The same clip goes the other way.
    }
  }
  const text = await heardLive
  // A Transcribe job is too slow for an answer. Asking again is quicker.
  if (text || asked || !spoke || expect) {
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
  const [focus, setFocus] = useState<CustomerRef | null>(null)
  const current = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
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
    /** Who the talk is about, until someone else is named or two minutes have passed. */
    const focusOn = (customer: CustomerRef | null) => {
      clearTimeout(current.current?.timer)
      current.current = customer && { id: customer.id, timer: setTimeout(() => focusOn(null), FOCUS_MS) }
      setFocus(customer)
    }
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
      else if ('listen' in p) settle('NOT SAVED, the shopkeeper said no')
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
      return lines.length > 1 ? speech(d.lang).readbackAll(lines)
        : speech(d.lang).readback({ ...d, customer: called(d.customer, d.lang) })
    }
    /** The card for a finished draft: check it, or first decide about the money that is too much. */
    const cardFor = (draft: Draft, listen: Listen): CardPhase => {
      const over = overpaid(draft)
      if (!over) return { name: 'confirming', draft, listen }
      const { customer, due, gave, extra } = over
      const ask = (lang: Lang) => speech(lang).overpaid(called(customer, lang), due, gave, extra)
      return { name: 'overpaid', draft, over, asked: 'back', title: ask('en'), text: ask(draft.lang), listen }
    }

    /** Opens the mic. Recording ends by itself at a silence, at `ms`, or when a new run begins. */
    const open = async (
      id: number, ms: number, quietMs: number, partial: (text: string) => void, final = partial, wordMs?: number,
    ) => {
      const rec = await startRecording(ms, quietMs, wordMs)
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
     * Listens for a spoken answer, twice at most. Every try is heard on its own. Failures here are
     * quiet: the buttons always still work.
     * @param plain what to do about these words, if the app can tell by itself
     * @param ask for words it cannot tell
     */
    const listenFor = async (
      id: number, expect: Expect, lang: Lang, plain: (heard: string) => (() => void) | null,
      ask?: (heard: Heard) => Promise<(() => void) | null>, hint?: string,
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
        // "do" may still become "do sau", so an amount waits for the whole clip.
        const go = expect !== 'amount' && alive(id) && plain(heard)
        if (go) sure = setTimeout(() => act(go), SURE_MS)
      }
      try {
        for (let attempt = 1; attempt <= VOICE_ANSWER_TRIES; attempt++) {
          const mic = await open(id, ANSWER_MS, ANSWER_QUIET_MS, show, show, ANSWER_WORD_MS)
          if (!mic) return
          setListen(id, 'listening')
          const clip = await mic.rec.done
          if (!alive(id)) return void mic.live.end()
          timeFrom(`${expect} answer: mic stopped`)
          setListen(id, 'thinking')
          const heard = await wordsOf(clip, mic.live, expect, hint)
          if (!alive(id)) return
          const go = plain(heard.text) ?? (heard.text.trim() && ask ? await ask(heard) : null)
          if (go) return act(go)
          if (!alive(id) || attempt === VOICE_ANSWER_TRIES) break
          setListen(id, 'retry')
          await say(speech(lang).again[expect], () => alive(id), undefined, lang)
          if (!alive(id)) return
        }
      } catch {
        // Keep the card, drop the voice step.
        return setListen(id, 'off')
      }
      setListen(id, 'tap')
    }

    /** Not an answer but a new sentence, like "no, it was Sunita". The card comes back if it makes no sense. */
    const asSentence = (card: CardPhase, heard: Heard) => () => {
      const next = begin()
      understand(next, heard, true, card).catch(() => {
        if (alive(next)) setPhase({ ...card, listen: 'tap' })
      })
    }
    const isSentence = (heard: string) => heard.trim().split(/\s+/).length > ANSWER_WORDS

    const listenYesNo = (id: number, card: Extract<CardPhase, { name: 'confirming' | 'confirming_new' }>) => {
      const { draft } = card
      const onCard = [draft.amount, ...draft.more.map((m) => m.amount), 'target' in draft ? draft.target?.amount : null]
      /** "No, make it 70" is a correction, not a plain no. */
      const corrects = (heard: string) => {
        const amount = readAmount(heard)
        return amount !== null && !onCard.includes(amount)
      }
      return listenFor(
        id, 'yes_no', draft.lang,
        (heard) => {
          if (corrects(heard)) return null
          const { status } = readYesNo(heard, draft.action)
          return status === 'yes' ? accept : status === 'no' ? cancel : null
        },
        async (heard) => (corrects(heard.text) || isSentence(heard.text) ? asSentence(card, heard) : null),
      )
    }

    const listenAmount = (id: number, card: Extract<CardPhase, { name: 'asking_amount' }>) => {
      const { customer, action } = card.need
      return listenFor(
        id, 'amount', card.lang,
        (heard) => {
          if (isSentence(heard)) return null
          const amount = readAmountAnswer(heard)
          const all = action === 'payment' && customer ? lookUp(customer.id)?.balance ?? 0 : 0
          if (amount === 'all') return all > 0 ? () => fillAmount(all, true) : null
          if (amount !== null) return () => fillAmount(amount, true)
          return readYesNo(heard, action).status === 'no' ? cancel : null
        },
        async (heard) => (isSentence(heard.text) ? asSentence(card, heard) : null),
      )
    }

    const listenOverpaid = (id: number, card: Extract<CardPhase, { name: 'overpaid' }>) => {
      const { gave, extra, due } = card.over
      return listenFor(
        id, 'overpay_choice', card.draft.lang,
        (heard) => {
          const amount = readAmount(heard)
          if (amount !== null && ![gave, extra, due].includes(amount)) return null
          const said = readOverpay(heard)
          if (!said) return null
          if (said === 'no') return card.asked === 'keep' ? cancel : askToKeep
          const what = said === 'yes' ? card.asked : said
          return () => handleExtra(what, true)
        },
        async (heard) => (readAmount(heard.text) !== null || isSentence(heard.text) ? asSentence(card, heard) : null),
      )
    }

    const listenChoice = (id: number, card: Extract<CardPhase, { name: 'choosing' }>) => {
      const { choice, lang } = card
      const refs = choice.candidates.map(({ id: cid, name, description }) => (
        { id: cid, name, description, balance: lookUp(cid)?.balance }))
      const known = refs.map((c) => ({ ...c, description_hi: lookUp(c.id)?.description_hi }))
      const then = (r: ReturnType<typeof readChoice>) => {
        const picked = r.status === 'chosen' && choice.candidates.find((c) => c.id === r.customer_id)
        return picked ? () => pick(picked, true) : null
      }
      return listenFor(
        id, 'customer_choice', lang,
        (heard) => then(readChoice(heard, known)) ?? (readYesNo(heard, 'credit').status === 'no' ? cancel : null),
        async (heard) => then(await api.interpretChoice(heard.text, refs)),
        known.map((c) => [c.name, c.description, c.balance].filter(Boolean).join(', ')).join('. '),
      )
    }

    const answerByVoice = (id: number, card: CardPhase) => {
      switch (card.name) {
        case 'choosing': return listenChoice(id, card)
        case 'asking_amount': return listenAmount(id, card)
        case 'overpaid': return listenOverpaid(id, card)
        default: return listenYesNo(id, card)
      }
    }

    /** Shows a card, reads it aloud, then listens (only if the shopkeeper was speaking). */
    const present = async (id: number, card: CardPhase, byVoice: boolean) => {
      setPhase(card)
      mark('card shown')
      if (card.name === 'choosing' || card.name === 'asking_amount') {
        await say(card.text, () => alive(id), undefined, card.lang)
      } else if (card.name === 'overpaid') {
        await say(card.text, () => alive(id), called(card.over.customer, card.draft.lang).name, card.draft.lang)
      } else {
        const { draft, name } = card
        if (name === 'confirming' && draft.balanceAfter !== null) {
          // Fetched now, so it can be heard the moment it is saved.
          void prepare(savedLine(draft), called(draft.customer, draft.lang).name, draft.lang).catch(() => {})
        }
        const first = name === 'confirming' ? called(draft.customer, draft.lang).name : draft.name
        await say(draft.text, () => alive(id), first, draft.lang)
      }
      if (!alive(id)) return
      // A phone number is typed, so there is no yes or no to listen for.
      if (byVoice && !(card.name === 'confirming_new' && card.draft.asking)) await answerByVoice(id, card)
      else setListen(id, 'off')
    }

    /** Asks only for the amount. The rest is already known. */
    const askAmount = (id: number, need: Need, lang: Lang, byVoice: boolean, reply?: string) => {
      const ask = (l: Lang) => speech(l).howMuch(need.customer ? called(need.customer, l).name : need.newName, need.action)
      return present(id, {
        name: 'asking_amount', need, lang, title: ask('en'), text: reply ?? ask(lang), listen: 'speaking',
      }, byVoice)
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
        focus: current.current?.id,
      })
      mark('understood')
      if (!alive(id)) return
      const lang = r.lang ?? languageOf(transcript, language)
      lastLang = lang
      if (card && r.status === 'unclear') {
        setPhase({ ...card, listen: 'tap' })
        return
      }
      nextTurn()
      settle('NOT SAVED, corrected in the next turn')
      switch (r.status) {
        case 'ready': {
          const draft: Draft = {
            action: r.action, customer: r.customer, amount: r.amount, note: r.note, transcript: r.transcript,
            target: r.target_entry, balanceAfter: r.balance_after, more: r.more ?? [], requestId: newId(), lang, text: '',
          }
          const people = new Set(linesOf(draft).map((line) => line.customer.id))
          focusOn(people.size > 1 ? null : r.customer)
          remember(transcript, `WAITING FOR YES: ${inWords(draft)}`)
          draft.text = r.reply ?? spoken(draft)
          return present(id, cardFor(draft, 'speaking'), byVoice)
        }
        case 'needs_choice':
          {
          const text = r.reply ?? speech(lang).whichOne(
            called(r.candidates[0]!, lang).name, r.candidates.map((c) => called(c, lang).description || c.description))
          const what = `${r.action} ${r.amount ?? ''}${r.note ? ` (${r.note})` : ''}`
          remember(transcript, `ASKED: "${text}" for ${what}, one of ${r.candidates.map((c) => `${c.description} [${c.id}]`).join(' or ')}`)
          return present(id, { name: 'choosing', choice: r, lang, text, listen: 'speaking' }, byVoice)
        }
        case 'needs_amount': {
          const need: Need = {
            action: r.action, customer: r.customer, newName: r.new_customer_name ?? '',
            newAbout: r.new_customer_description ?? '', note: r.note, transcript,
          }
          focusOn(r.customer)
          const whose = r.customer ? `${r.customer.name} [${r.customer.id}]` : `a new customer, ${need.newName}`
          remember(transcript, `ASKED: "${r.text}" for a ${r.action}${r.note ? ` (${r.note})` : ''} of ${whose}`)
          return askAmount(id, need, lang, byVoice, r.reply)
        }
        case 'needs_new_customer': {
          focusOn(null)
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
          focusOn(r.customer)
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
      focusOn(customer)
      nextTurn()
      if (action === 'query_balance') {
        const balance = lookUp(c.id)?.balance ?? null
        remember(`(chose ${c.name}, ${c.description})`, `ANSWERED: ${c.name} [${c.id}] owes ${balance ?? 'unknown'}`)
        void showAnswer(id, {
          customer, balance, transcript, text: balance === null ? c.confirm_text : speech(lang).owes(called(customer, lang), balance),
        }, lang)
        return
      }
      if (amount === null && (action === 'credit' || action === 'payment') && !choice.more?.length) {
        remember(`(chose ${c.name}, ${c.description})`, `ASKED: how much, for a ${action} of ${c.name} [${c.id}]`)
        void askAmount(id, { action, customer, newName: '', newAbout: '', note, transcript }, lang, byVoice)
        return
      }
      const draft: Draft = {
        action, customer, amount, note, transcript,
        target: c.target_entry ?? null, balanceAfter: c.balance_after ?? null,
        more: choice.more ?? [], requestId: newId(), lang, text: '',
      }
      remember(`(chose ${c.name}, ${c.description})`, `WAITING FOR YES: ${inWords(draft)}`)
      draft.text = spoken(draft)
      void present(id, cardFor(draft, 'speaking'), byVoice)
    }

    /** The missing amount, said or typed. */
    const fillAmount = (amount: number, byVoice = false) => {
      const p = phaseRef.current
      if (p.name !== 'asking_amount') return
      const id = begin()
      nextTurn()
      const { need: { action, customer, newName, newAbout, note, transcript }, lang } = p
      const same = { action, amount, note, transcript, more: [], requestId: newId(), lang, text: '' }
      if (!customer) {
        remember(`${amount}`, `WAITING FOR YES: ${action} ${amount} for a new customer, ${newName}`)
        const draft = worded({ ...same, name: newName, description: newAbout, phone: '', asking: true })
        void present(id, { name: 'confirming_new', draft, listen: 'speaking' }, byVoice)
        return
      }
      const balance = lookUp(customer.id)?.balance
      const draft: Draft = {
        ...same, customer, target: null, balanceAfter: balance === undefined ? null : balance + signed(action, amount),
      }
      remember(`${amount}`, `WAITING FOR YES: ${inWords(draft)}`)
      draft.text = spoken(draft)
      void present(id, cardFor(draft, 'speaking'), byVoice)
    }

    /** "No, I did not give it back." Nothing is written down on a plain no, so this asks the other way round. */
    const askToKeep = () => {
      const p = phaseRef.current
      if (p.name !== 'overpaid') return
      const ask = (lang: Lang) => speech(lang).keepIt(p.over.extra)
      void present(begin(), { ...p, asked: 'keep', title: ask('en'), text: ask(p.draft.lang), listen: 'speaking' }, true)
    }

    /** The extra money was handed back, or stays with the shop for next time. Either way it is saved at once. */
    const handleExtra = (what: 'back' | 'keep', byVoice = false) => {
      const p = phaseRef.current
      if (p.name !== 'overpaid') return
      const { draft, over } = p
      const next = what === 'keep' ? { ...draft, kept: [...(draft.kept ?? []), over.customer.id] } : withoutExtra(draft, over)
      if (!next) {
        settle(`NOT SAVED, ${over.customer.name} owed nothing and got the money back`)
        begin()
        setPhase({ name: 'idle' })
        return
      }
      // Two people can both have given too much.
      const card = cardFor(next, 'speaking')
      if (card.name === 'overpaid') void present(begin(), card, byVoice)
      else write(next.transcript, (id) => saveDraft(id, next))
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

    const savedLine = (d: Draft, balance = d.balanceAfter ?? 0) =>
      (new Set(linesOf(d).map((line) => line.customer.id)).size > 1 ? speech(d.lang).allSaved
        // By now it is clear which Ramesh it was.
        : speech(d.lang).savedNow({ ...called(d.customer, d.lang), description: '' }, balance))

    /**
     * When the new balance is already known, it shows "Saved" at once and the save finishes behind it.
     * A save that fails takes that back, and is never sent again by itself.
     * @param first said before the result
     */
    const saveDraft = async (id: number, draft: Draft, first = '') => {
      timeFrom('confirmed')
      const turn = settle(`SAVED: ${inWords(draft)}`) ?? remember(draft.transcript, `SAVED: ${inWords(draft)}`)
      const show = (balance: number) => {
        setPhase({ name: 'saved', customer: draft.customer, balance, entries: draft.more.length + 1 })
        mark('shown as saved')
        void say(`${first}${savedLine(draft, balance)}`, () => alive(id) && phaseRef.current.name !== 'error',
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
      focusOn(customer)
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
      const next: Draft = {
        ...draft,
        notice: undefined,
        ...(at ? {} : { action, amount }),
        balanceAfter: draft.balanceAfter !== null && (shared || moves(0, draft.customer.id))
          ? draft.balanceAfter + change : draft.balanceAfter,
        more: draft.more.map((m, i) => ({
          ...m,
          ...(at === i + 1 ? { action: action as EntryType, amount } : {}),
          ...(m.customer && m.balance_after != null && moves(i + 1, m.customer.id)
            ? { balance_after: m.balance_after + change } : {}),
        })),
      }
      settle(`WAITING FOR YES: ${inWords(next)}`)
      setPhase(cardFor({ ...next, text: spoken(next) }, 'off'))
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

    /** The shopkeeper is talking about someone else now. */
    const clearFocus = () => {
      memory = []
      focusOn(null)
    }

    return {
      startMic, stopMic, submitText, pick, accept, cancel, replay, answer, hold, revise, fill, fillAmount, handleExtra, clearFocus,
    }
  }, [onSaved, onLost])

  useEffect(
    () => () => {
      run.current += 1
      recording.current?.stop()
      clearTimeout(current.current?.timer)
      stopPlayback()
    },
    [],
  )

  /** Leaving the screen closes the mic, but a save already under way is allowed to finish. */
  const leave = useCallback(() => {
    if (phaseRef.current.name !== 'saving') actions.cancel()
  }, [actions])

  return { phase, focus, leave, ...actions }
}

export type VoiceFlow = ReturnType<typeof useVoiceFlow>
