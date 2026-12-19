import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type ApiErrorKind } from '../api'
import { MicError, startRecording, stopPlayback, unlockAudio, type Clip, type MicErrorKind, type Recording } from '../audio'
import { say } from '../lib/say'
import { normalizePhone, showPhone } from '../lib/phone'
import { problems } from '../lib/problems'
import { errorKind, type SavedMark } from '../lib/shop'
import { already, askPhone, newCustomer, owes, readback, savedNow, saveToOwner, spokenAs, unclear, whichOne } from '../lib/sentences'
import type { Action, Candidate, ChoiceResponse, CustomerRef, EntryType, LedgerCustomer, TargetEntry } from '../lib/types'
import { streamClient } from './stream-client'

export const MAX_RECORD_MS = 15_000
/** How long a silence ends a live recording, and how long to wait for its last words. */
const STREAM_QUIET_MS = 1_300
const STREAM_END_MS = 8_000
export const YESNO_MS = 4_000
export const CHOOSE_MS = 5_000
/** Long enough for the check mark to draw itself. The toast carries on after it. */
const SAVED_MS = 1_150
const VOICE_ANSWER_TRIES = 2

/** What will be written once the shopkeeper says yes. */
export interface Draft {
  action: Action
  customer: CustomerRef
  amount: number | null
  note: string
  transcript: string
  target: TargetEntry | null
  balanceAfter: number | null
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
  transcript: string
  text: string
  /** Set once the customer exists, so a retry never creates them twice. */
  createdId?: string
}

/** The spoken-answer step that runs alongside the buttons on a card. */
export type Listen = 'speaking' | 'listening' | 'thinking' | 'retry' | 'off'

export type FlowError = ApiErrorKind | MicErrorKind | 'unsure'

export type Phase =
  | { name: 'idle' }
  | { name: 'opening' }
  | { name: 'recording'; partial: string }
  | { name: 'uploading' }
  | { name: 'transcribing' }
  | { name: 'interpreting'; transcript: string }
  | { name: 'confirming'; draft: Draft; listen: Listen }
  | { name: 'choosing'; choice: ChoiceResponse; listen: Listen }
  | { name: 'confirming_new'; draft: NewDraft; listen: Listen }
  | { name: 'answering'; customer: CustomerRef; balance: number | null; text: string; transcript: string }
  | { name: 'unclear'; transcript: string }
  | { name: 'saving'; transcript: string }
  | { name: 'saved'; customer: CustomerRef; balance: number }
  | { name: 'error'; kind: FlowError; retry?: () => void }

type CardPhase = Extract<Phase, { listen: Listen }>

const worded = (d: NewDraft): NewDraft => ({
  ...d, text: d.asking ? askPhone(d.name) : newCustomer(d.name, d.action, d.amount),
})

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const flowError = (cause: unknown): FlowError =>
  cause instanceof MicError ? cause.kind : errorKind(cause)

async function transcribe(clip: Clip): Promise<string> {
  const { upload_url, s3_key } = await api.getUploadUrl(clip.ext)
  await api.uploadAudio(upload_url, clip.blob)
  const { job_name } = await api.startTranscribe(s3_key)
  return api.pollTranscript(job_name)
}

/**
 * The voice screen's state machine. Every start, tap or cancel opens a new "run"; anything
 * still waiting on an older run sees that it is stale and does nothing. That is what lets a
 * tap and a spoken answer race safely: whichever comes first wins.
 */
export function useVoiceFlow(
  onSaved: (mark: SavedMark) => void,
  customers: LedgerCustomer[],
) {
  const [phase, setPhaseState] = useState<Phase>({ name: 'idle' })
  const phaseRef = useRef<Phase>(phase)
  const run = useRef(0)
  const recording = useRef<Recording | undefined>(undefined)
  const streaming = useRef(false)
  const endStream = useRef(() => {})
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
    /** How a customer is called aloud. */
    const called = (customer: CustomerRef) => spokenAs(customer, everyone.current)
    const begin = () => {
      run.current += 1
      recording.current?.stop()
      recording.current = undefined
      if (streaming.current) {
        streaming.current = false
        void streamClient()?.then((s) => s.stopStream()).catch(() => {})
      }
      stopPlayback()
      return run.current
    }
    const cancel = () => {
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

    const record = async (id: number, ms: number) => {
      const rec = await startRecording(ms)
      if (!alive(id)) {
        rec.stop()
        return null
      }
      recording.current = rec
      return rec
    }

    /** Listens for a spoken answer. Failures here are quiet: the buttons always still work. */
    const listenFor = async (id: number, ms: number, judge: (heard: string) => Promise<boolean>) => {
      try {
        for (let attempt = 0; attempt < VOICE_ANSWER_TRIES; attempt++) {
          const rec = await record(id, ms)
          if (!rec) return
          setListen(id, 'listening')
          const clip = await rec.done
          if (!alive(id)) return
          setListen(id, 'thinking')
          const heard = await transcribe(clip)
          if (!alive(id) || (await judge(heard)) || !alive(id)) return
          setListen(id, 'retry')
          await pause(1200)
          if (!alive(id)) return
        }
      } catch {
        // Keep the card, drop the voice step.
      }
      setListen(id, 'off')
    }

    const listenYesNo = (id: number) =>
      listenFor(id, YESNO_MS, async (heard) => {
        const { status } = await api.interpretYesNo(heard)
        if (!alive(id) || status === 'unclear') return false
        if (status === 'yes') accept()
        else cancel()
        return true
      })

    const listenChoice = (id: number, choice: ChoiceResponse) =>
      listenFor(id, CHOOSE_MS, async (heard) => {
        const refs = choice.candidates.map(({ id: cid, name, description }) => ({ id: cid, name, description }))
        const r = await api.interpretChoice(heard, refs)
        const picked = r.status === 'chosen' && choice.candidates.find((c) => c.id === r.customer_id)
        if (!alive(id) || !picked) return false
        pick(picked, true)
        return true
      })

    const answerByVoice = (id: number, card: CardPhase) =>
      card.name === 'choosing' ? listenChoice(id, card.choice) : listenYesNo(id)

    /** Shows a card, reads it aloud, then listens (only if the shopkeeper was speaking). */
    const present = async (id: number, card: CardPhase, byVoice: boolean) => {
      setPhase(card)
      if (card.name === 'choosing') {
        const { candidates } = card.choice
        await say(whichOne(candidates[0]?.name ?? '', candidates.map((c) => c.description)), () => alive(id))
      } else {
        await say(card.draft.text, () => alive(id), card.name === 'confirming' ? card.draft.customer.name : card.draft.name)
      }
      if (!alive(id)) return
      // A phone number is typed, so there is no yes or no to listen for.
      if (byVoice && !(card.name === 'confirming_new' && card.draft.asking)) await answerByVoice(id, card)
      else setListen(id, 'off')
    }

    const showAnswer = async (
      id: number,
      answer: Omit<Extract<Phase, { name: 'answering' }>, 'name'>,
    ) => {
      setPhase({ name: 'answering', ...answer })
      await say(answer.text, () => alive(id), answer.customer.name)
    }

    const understand = async (id: number, transcript: string, byVoice: boolean) => {
      if (!transcript.trim()) {
        setPhase({ name: 'unclear', transcript })
        return
      }
      setPhase({ name: 'interpreting', transcript })
      const r = await api.interpret(transcript)
      if (!alive(id)) return
      switch (r.status) {
        case 'ready': {
          const draft: Draft = {
            action: r.action, customer: r.customer, amount: r.amount, note: r.note, transcript: r.transcript,
            target: r.target_entry, balanceAfter: r.balance_after,
            text: readback({ ...r, customer: called(r.customer), target: r.target_entry }),
          }
          return present(id, { name: 'confirming', draft, listen: 'speaking' }, byVoice)
        }
        case 'needs_choice':
          return present(id, { name: 'choosing', choice: r, listen: 'speaking' }, byVoice)
        case 'needs_new_customer': {
          const spoken = normalizePhone(r.new_customer_phone ?? '')
          const draft = worded({
            action: r.action, name: r.new_customer_name, description: r.new_customer_description ?? '',
            phone: spoken ? showPhone(spoken) : '', asking: !spoken,
            amount: r.amount, note: r.note, transcript: r.transcript, text: '',
          })
          return present(id, { name: 'confirming_new', draft, listen: 'speaking' }, byVoice)
        }
        case 'answer':
          return showAnswer(id, {
            customer: r.customer, balance: r.balance, text: owes(called(r.customer), r.balance), transcript: r.transcript,
          })
        case 'unclear': {
          setPhase({ name: 'unclear', transcript: r.transcript })
          await say(unclear, () => alive(id))
        }
      }
    }

    const submitText = (text: string) => {
      const id = begin()
      unlockAudio()
      understand(id, text, false).catch((cause: unknown) => fail(id, flowError(cause), () => submitText(text)))
    }

    const runBatch = async (id: number) => {
      const rec = await record(id, MAX_RECORD_MS)
      if (!rec) return
      setPhase({ name: 'recording', partial: '' })
      const clip = await rec.done
      if (!alive(id)) return
      setPhase({ name: 'uploading' })
      const { upload_url, s3_key } = await api.getUploadUrl(clip.ext)
      await api.uploadAudio(upload_url, clip.blob)
      if (!alive(id)) return
      setPhase({ name: 'transcribing' })
      const { job_name } = await api.startTranscribe(s3_key)
      const transcript = await api.pollTranscript(job_name)
      if (alive(id)) await understand(id, transcript, true)
    }

    /** Live words while speaking. Returns false when the batch flow has to take over. */
    const runStream = async (id: number): Promise<boolean> => {
      const loading = streamClient()
      if (!loading) return false
      let heard = ''
      let quiet: ReturnType<typeof setTimeout> | undefined
      const on = () => alive(id) && streaming.current
      const hangUp = async () => {
        // Turns the mic off. The last words can take a moment, but a lost reply must not hold up the app.
        await Promise.race([loading.then((s) => s.stopStream()).catch(() => {}), pause(STREAM_END_MS)])
      }
      /** Ends the recording once, whoever asks first: a silence, the stop button or the time limit. */
      const finish = async () => {
        if (!on()) return
        streaming.current = false
        clearTimeout(quiet)
        setPhase({ name: 'transcribing' })
        await hangUp()
        if (alive(id)) await understand(id, heard, true)
      }
      const end = () => void finish().catch((cause: unknown) => fail(id, flowError(cause)))
      const show = (text: string) => {
        heard = text
        clearTimeout(quiet)
        if (on()) setPhase({ name: 'recording', partial: text })
      }
      try {
        const { startStream } = await loading
        await startStream(show, (text) => {
          show(text)
          // Transcribe also ends a piece at a short pause, so wait in case there is more.
          quiet = setTimeout(end, STREAM_QUIET_MS)
        })
      } catch {
        await hangUp()
        return false
      }
      if (!alive(id)) {
        if (!streaming.current) await hangUp()
        return true
      }
      streaming.current = true
      endStream.current = end
      setTimeout(end, MAX_RECORD_MS)
      setPhase({ name: 'recording', partial: heard })
      return true
    }

    const startMic = () => {
      const id = begin()
      unlockAudio()
      setPhase({ name: 'opening' })
      void (async () => {
        try {
          if (await runStream(id)) return
          if (alive(id)) await runBatch(id)
        } catch (cause) {
          const kind = flowError(cause)
          fail(id, kind, kind === 'mic_missing' ? undefined : startMic)
        }
      })()
    }

    const stopMic = () => {
      if (streaming.current) endStream.current()
      else if (recording.current) recording.current.stop()
      else cancel()
    }

    const pick = (c: Candidate, byVoice = false) => {
      const p = phaseRef.current
      if (p.name !== 'choosing') return
      const id = begin()
      const { action, amount, note, transcript } = p.choice
      const customer = { id: c.id, name: c.name, description: c.description }
      if (action === 'query_balance') {
        const balance = lookUp(c.id)?.balance ?? null
        void showAnswer(id, {
          customer, balance, transcript, text: balance === null ? c.confirm_text : owes(called(customer), balance),
        })
        return
      }
      const draft: Draft = {
        action, customer, amount, note, transcript,
        target: c.target_entry ?? null, balanceAfter: c.balance_after ?? null,
        text: readback({ action, customer: called(customer), amount, note, target: c.target_entry ?? null }),
      }
      void present(id, { name: 'confirming', draft, listen: 'speaking' }, byVoice)
    }

    /** @param first said before the result */
    const saveDraft = async (id: number, draft: Draft, first = '') => {
      const { entry_id, balance } = await api.saveEntry({
        action: draft.action,
        customer_id: draft.customer.id,
        ...(draft.amount === null ? {} : { amount: draft.amount }),
        note: draft.note,
        transcript: draft.transcript,
        ...(draft.target ? { entry_id: draft.target.entry_id } : {}),
      })
      // Tell the ledger even if the shopkeeper has already started the next sentence.
      onSaved({ customerId: draft.customer.id, entryId: entry_id })
      if (!alive(id)) return
      setPhase({ name: 'saved', customer: draft.customer, balance })
      void say(`${first}${savedNow(called(draft.customer), balance)}`, () => alive(id), draft.customer.name)
      await pause(SAVED_MS)
      if (alive(id)) setPhase({ name: 'idle' })
    }

    const saveNew = async (id: number, draft: NewDraft) => {
      let customer: CustomerRef = { id: draft.createdId ?? '', name: draft.name.trim(), description: draft.description.trim() }
      const entry = {
        action: draft.action, amount: draft.amount, note: draft.note, transcript: draft.transcript, target: null,
      }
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
            const sign = draft.action === 'payment' ? -1 : 1
            return present(id, {
              name: 'confirming', listen: 'speaking',
              draft: {
                ...entry, customer, notice, balanceAfter: theirs ? theirs.balance + sign * draft.amount : null,
                text: saveToOwner(made.name, draft.amount),
              },
            }, false)
          }
        }
        draft.createdId = made.customer_id
      }
      await saveDraft(
        id, { ...entry, customer, balanceAfter: null, text: draft.text },
        known ? `${already(customer.name)} ` : '',
      )
    }

    const write = (transcript: string, job: (id: number) => Promise<void>) => {
      const id = begin()
      setPhase({ name: 'saving', transcript })
      job(id).catch((cause: unknown) => {
        const kind = flowError(cause)
        // A lost reply may still have been saved, so never offer a blind retry for it.
        const unsure = kind === 'timeout' || kind === 'offline'
        fail(id, unsure ? 'unsure' : kind, unsure ? undefined : () => write(transcript, job))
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
    const revise = (action: Action, amount: number) => {
      const p = phaseRef.current
      if (p.name !== 'confirming') return
      hold()
      const { draft } = p
      const sign = (a: Action) => ((a === 'change_amount' ? draft.target?.type : a) === 'payment' ? -1 : 1)
      const before = (draft.balanceAfter ?? 0) - sign(draft.action) * (draft.amount ?? 0)
      const next = { ...draft, action, amount }
      setPhase({
        name: 'confirming',
        listen: 'off',
        draft: {
          ...next,
          balanceAfter: draft.balanceAfter === null ? null : before + sign(action) * amount,
          text: readback({ ...next, customer: called(next.customer) }),
        },
      })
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
  }, [onSaved])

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
