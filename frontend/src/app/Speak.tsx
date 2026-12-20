import { GearSixIcon, KeyboardIcon, MicrophoneIcon, PaperPlaneTiltIcon, StopIcon, XIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAccount } from '../account/session'
import { micLevel } from '../audio'
import { possessive, rupees } from '../lib/format'
import { ease, glide } from '../lib/motion'
import { problems } from '../lib/problems'
import { useShop } from '../lib/shop'
import { TIMING, useTiming } from '../lib/timing'
import type { LedgerCustomer } from '../lib/types'
import { Scarf } from '../ui/Scarf'
import { Sheet } from '../ui/Sheet'
import { Snow } from '../ui/Snow'
import { Wave } from '../ui/Wave'
import { useVoiceFlow, type FlowError, type Phase } from '../voice/useVoiceFlow'
import { Result } from './Results'
import { Settings } from './Settings'
import { useShell } from './ShellContext'

const NOBODY: LedgerCustomer[] = []
const EXAMPLES = ['Suresh took 200 on credit', 'Rafiq paid back 500', 'How much does Gurpreet owe?']
const THINKING: Phase['name'][] = ['transcribing', 'interpreting']
const TITLES: Partial<Record<Phase['name'], string>> = {
  choosing: 'Which customer?', answering: 'Balance', saying: 'Khata Munshi', asking_amount: 'How much?', overpaid: 'Too much money',
}
const SHEETS: Phase['name'][] = ['confirming', 'choosing', 'confirming_new', 'asking_amount', 'overpaid', 'answering', 'saying', 'unclear', 'saving', 'saved', 'error']

/** Rings that grow out of the mic with the sound of the voice. */
function Rings() {
  const box = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    if (still || !box.current) return
    const rings = [...box.current.children] as HTMLElement[]
    let frame = 0
    let level = 0
    const loop = (ms: number) => {
      level += (Math.max(0.1, micLevel()) - level) * 0.2
      rings.forEach((ring, i) => {
        const breath = Math.sin(ms / 620 - i * 0.9) * 0.03
        ring.style.transform = `scale(${1.16 + i * 0.3 + level * (0.35 + i * 0.4) + breath})`
        ring.style.opacity = String((0.5 - i * 0.12) * (0.6 + level * 0.6))
      })
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [still])
  return (
    <motion.div
      ref={box}
      className="rings"
      aria-hidden="true"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={{ duration: 0.25 }}
    >
      <i />
      <i />
      <i />
    </motion.div>
  )
}

/** Window height, so the mic can travel an exact distance using transforms alone. */
function useHeight() {
  const [h, setH] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setH(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return h
}

const word = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0 },
  transition: { duration: 0.2 },
}

/** How long each step took, for ?debug=1. */
function Timing() {
  const lines = useTiming()
  return lines.length ? <pre className="timing" aria-hidden="true">{lines.join('\n')}</pre> : null
}

/** Everything that is not the mic. It blurs away while the shopkeeper talks. */
const veil = (shown: boolean) => ({
  initial: false as const,
  inert: !shown,
  animate: shown
    ? { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
    : { opacity: 0, scale: 0.96, y: 8, filter: 'blur(8px)' },
  transition: { duration: 0.25, ease },
})

export function Speak() {
  const { noteSaved, ledger } = useShop()
  const { toast, setQuiet } = useShell()
  const { shopName } = useAccount()
  const lost = useCallback(
    (name: string, kind: FlowError) =>
      toast(kind === 'unsure'
        ? { text: `${possessive(name)} entry may not be saved`, detail: 'Check the ledger before adding it again.' }
        : { text: `${possessive(name)} entry was not saved`, detail: problems[kind] }),
    [toast],
  )
  const flow = useVoiceFlow(noteSaved, ledger.data?.customers ?? NOBODY, lost)
  const { phase, cancel } = flow
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [settings, setSettings] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const height = useHeight()

  const listening = phase.name === 'recording' || phase.name === 'opening'
  const thinking = THINKING.includes(phase.name)
  const sheet = SHEETS.includes(phase.name)
  const alone = listening || thinking

  useEffect(() => {
    setQuiet(alone)
    return () => setQuiet(false)
  }, [alone, setQuiet])

  useEffect(() => {
    if (phase.name !== 'saved') return
    const { customer, balance, entries } = phase
    const detail =
      balance > 0 ? `${customer.name} owes ${rupees(balance)}` : balance < 0 ? `${rupees(balance)} credit` : 'All settled'
    setText('')
    // After the check mark, so the toast arrives as the sheet leaves.
    const timer = setTimeout(() => toast({
      text: entries > 1 ? `Saved ${entries} entries` : `Saved to ${possessive(customer.name)} khata`, detail,
    }), 1000)
    return () => clearTimeout(timer)
  }, [phase, toast])

  useEffect(() => {
    if (typing) input.current?.focus({ preventScroll: true })
  }, [typing])

  const tapOrb = () => {
    if (listening) flow.stopMic()
    else if (typing) setTyping(false)
    else flow.startMic()
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    input.current?.blur()
    flow.submitText(text.trim())
  }

  // The orb rests a little above the middle. While typing it drops to just above the bottom bar.
  const orb = listening
    ? { y: 0, scale: 1.14 }
    : thinking
      ? { y: 0, scale: 0.62 }
      : typing
        ? { y: height / 2 - 150, scale: 0.4 }
        : { y: -56, scale: 1 }
  const typeShown = typing && !alone

  return (
    <div className="speak on-red">
      <div className="speak-sky lines" aria-hidden="true">
        <i />
        <i />
      </div>
      <Snow faint />
      <motion.header className="speak-head" {...veil(!alone)}>
        <h1>{shopName}</h1>
        <button type="button" className="icon-btn" aria-label="Settings" onClick={() => setSettings(true)}>
          <GearSixIcon size={22} />
        </button>
      </motion.header>

      <AnimatePresence>
        {flow.focus && !sheet && (
          <motion.p key={flow.focus.id} className="speak-focus glass" {...word}>
            <span>About {flow.focus.name}</span>
            <button type="button" aria-label={`Stop talking about ${flow.focus.name}`} onClick={flow.clearFocus}>
              <XIcon size={16} weight="bold" />
            </button>
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {alone && (
          <motion.div
            key="line"
            className="speak-wave"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <Wave mode={listening ? 'live' : 'busy'} />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div className="orb-spot" initial={false} animate={orb} transition={glide}>
        <AnimatePresence>{listening && <Rings key="rings" />}</AnimatePresence>
        <button
          type="button"
          className={`orb${listening ? ' is-live' : ''}${thinking ? ' is-thinking' : ''}`}
          aria-label={listening ? 'Stop listening' : typing ? 'Use the microphone' : 'Speak an entry'}
          disabled={thinking || sheet}
          onClick={tapOrb}
        >
          {listening ? (
            <StopIcon size={48} weight="fill" />
          ) : (
            <span className="orb-mic">
              <MicrophoneIcon size={60} weight="fill" />
              <Scarf size={60} />
            </span>
          )}
        </button>
      </motion.div>

      <div className="speak-say" role="status">
        <AnimatePresence mode="wait">
          {listening && (
            <motion.div key="listening" {...word}>
              <strong>{phase.ask ?? (phase.name === 'opening' ? 'Opening the mic…' : 'Listening…')}</strong>
              <span>{(phase.name === 'recording' && phase.partial) || 'Tap to stop'}</span>
            </motion.div>
          )}
          {thinking && (
            <motion.div key="thinking" {...word}>
              <strong className="shine">Thinking…</strong>
              {phase.name === 'interpreting' && phase.transcript && <span>“{phase.transcript}”</span>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <motion.div className="speak-hint" {...veil(!alone && !typing)}>
        <p>Tap and say who, how much, and gave or got</p>
        <button type="button" className="btn btn-glass glass" onClick={() => setTyping(true)}>
          <KeyboardIcon size={20} /> Type instead
        </button>
      </motion.div>

      <motion.form
        className="speak-type"
        onSubmit={send}
        inert={!typeShown}
        initial={false}
        animate={typeShown ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: typing ? 0 : 140, scale: 0.92 }}
        transition={glide}
      >
        <label htmlFor="say-it">Type the entry</label>
        <div className="type-box glass">
          <input
            ref={input} id="say-it" name="entry" autoComplete="off" enterKeyHint="send" maxLength={200}
            placeholder="Rafiq took 200…" value={text} onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" aria-label="Send" disabled={!text.trim()}>
            <PaperPlaneTiltIcon size={20} weight="fill" />
          </button>
        </div>
        <ul>
          {EXAMPLES.map((example) => (
            <li key={example}>
              <button
                type="button"
                onClick={() => {
                  setText(example)
                  input.current?.focus()
                }}
              >
                {example}
              </button>
            </li>
          ))}
        </ul>
      </motion.form>

      <Sheet
        open={sheet}
        quietTitle
        title={TITLES[phase.name] ?? 'Check the entry'}
        onClose={() => {
          if (phase.name !== 'saving') cancel()
        }}
      >
        <Result
          key={phase.name}
          phase={phase}
          flow={flow}
          onType={() => {
            cancel()
            setTyping(true)
          }}
        />
      </Sheet>
      {TIMING && <Timing />}
      <Settings open={settings} onClose={() => setSettings(false)} />
    </div>
  )
}
