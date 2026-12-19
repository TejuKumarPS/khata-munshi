/** Recording and playback. Follows the reference code in the Person C roadmap. */
import type { Lang } from './lib/lang'

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']

export type MicErrorKind = 'mic_denied' | 'mic_missing'

export class MicError extends Error {
  readonly kind: MicErrorKind
  constructor(kind: MicErrorKind) {
    super(kind)
    this.name = 'MicError'
    this.kind = kind
  }
}

export interface Clip {
  blob: Blob
  ext: 'webm' | 'mp4'
  /** False when nobody seems to have said anything. */
  spoke: boolean
}

export interface Recording {
  /** Resolves when the clip is complete, whether by stop() or by the time limit. */
  done: Promise<Clip>
  stop: () => void
  mic: MediaStream
}

let ctx: AudioContext | undefined
let analyser: AnalyserNode | undefined
let samples: Uint8Array<ArrayBuffer> | undefined
let stopSound: (() => void) | undefined

function context(): AudioContext {
  ctx ??= new AudioContext()
  return ctx
}

/**
 * iPhones play quietly, as in a phone call, for as long as they think the page is recording. This tells
 * them which of the two it is. Other phones do not have it and do not need it.
 */
function audioFor(type: 'playback' | 'play-and-record') {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (session) session.type = type
}

/** Average loudness that speech is brought up to. Polly's own is about a third of this. */
const LOUD = 0.3

/**
 * Plays speech as loud as a phone can without it breaking up: quiet words are lifted, and a limiter
 * holds the loudest ones just under the maximum.
 */
export function louder(c: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const wave = buffer.getChannelData(0)
  let sum = 0
  let count = 0
  // Pauses do not count, or a sentence with many of them would come out too loud.
  for (const v of wave) if (Math.abs(v) > 0.01) { sum += v * v; count++ }
  const src = c.createBufferSource()
  src.buffer = buffer
  const gain = c.createGain()
  gain.gain.value = count ? Math.min(6, Math.max(1, LOUD / Math.sqrt(sum / count))) : 1
  const limit = c.createDynamicsCompressor()
  limit.threshold.value = -10
  limit.knee.value = 6
  limit.ratio.value = 20
  limit.attack.value = 0.002
  limit.release.value = 0.12
  const out = c.createGain()
  out.gain.value = 1.1
  src.connect(gain).connect(limit).connect(out).connect(c.destination)
  return src
}

/** iPhone Safari only plays sound after a tap, so call this inside the first one. */
export function unlockAudio() {
  const c = context()
  if (c.state === 'suspended') void c.resume()
}

export function pickType(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
}

/** Loudness of the open microphone, 0 to 1. Zero when nothing is recording. */
export function micLevel(): number {
  if (!analyser || !samples) return 0
  analyser.getByteTimeDomainData(samples)
  let sum = 0
  for (const v of samples) sum += ((v - 128) / 128) ** 2
  return Math.min(1, Math.sqrt(sum / samples.length) * 4)
}

const LISTEN_EVERY_MS = 40
/** A click or a knock is shorter than this, and a word in a sentence is longer. */
const WORD_MS = 180

/**
 * Notices when someone has finished talking. Feed it the loudness every LISTEN_EVERY_MS. What counts
 * as talking depends on how noisy the shop is and on how loud the voice has been.
 * @param wordMs how long a sound has to be to count as talking
 */
export function silenceDetector(quietMs: number, wordMs = WORD_MS) {
  let low = 1
  let high = 0
  let talking = 0
  let quiet = 0
  let spoke = false
  return {
    /** True once there was speech and then `quietMs` of silence. */
    hear(level: number): boolean {
      low = Math.min(low, level)
      high = Math.max(high, level)
      if (level > Math.max(0.006, low * 2.5, high * 0.15)) {
        talking += LISTEN_EVERY_MS
        quiet = 0
        if (talking >= wordMs) spoke = true
      } else {
        quiet += LISTEN_EVERY_MS
        if (quiet >= 300 && !spoke) talking = 0
      }
      return spoke && quiet >= quietMs
    },
    /** A microphone that measures nothing at all is not proof of silence. */
    spoke: () => spoke || high === 0,
  }
}

/**
 * @param quietMs stops by itself this long after the last word
 * @param wordMs shorter for a one-word answer: "das" is over in a fifth of a second
 */
export async function startRecording(maxMs: number, quietMs: number, wordMs = WORD_MS): Promise<Recording> {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) throw new MicError('mic_missing')
  let mic: MediaStream
  audioFor('play-and-record')
  try {
    mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    })
  } catch (cause) {
    const missing = cause instanceof DOMException && cause.name === 'NotFoundError'
    throw new MicError(missing ? 'mic_missing' : 'mic_denied')
  }

  const source = context().createMediaStreamSource(mic)
  const node = context().createAnalyser()
  // Long enough to leave no gap between two looks at the sound.
  node.fftSize = 2048
  source.connect(node)
  analyser = node
  samples = new Uint8Array(node.fftSize)

  const type = pickType()
  const rec = new MediaRecorder(mic, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const stop = () => {
    if (rec.state === 'recording') rec.stop()
  }
  const voice = silenceDetector(quietMs, wordMs)
  const wave = new Float32Array(node.fftSize)
  const listening = setInterval(() => {
    node.getFloatTimeDomainData(wave)
    if (voice.hear(Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length))) stop()
  }, LISTEN_EVERY_MS)
  const done = new Promise<Clip>((resolve) => {
    rec.onstop = () => {
      clearTimeout(timer)
      clearInterval(listening)
      mic.getTracks().forEach((t) => t.stop())
      source.disconnect()
      if (analyser === node) analyser = undefined
      const mime = rec.mimeType || 'audio/webm'
      resolve({ blob: new Blob(chunks, { type: mime }), ext: mime.includes('mp4') ? 'mp4' : 'webm', spoke: voice.spoke() })
    }
  })
  rec.start()
  const timer = setTimeout(stop, maxMs)
  return { done, stop, mic }
}

export function stopPlayback() {
  stopSound?.()
  stopSound = undefined
}

/** Resolves when the sound ends or is stopped. */
export async function playBase64(b64: string): Promise<void> {
  unlockAudio()
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const buffer = await context().decodeAudioData(bytes.buffer)
  stopPlayback()
  audioFor('playback')
  await new Promise<void>((resolve) => {
    const src = louder(context(), buffer)
    src.onended = () => resolve()
    stopSound = () => src.stop()
    src.start()
  })
}

/**
 * The browser's own voice: Indian English first, then any English, then Hindi. Used in sample mode and when Polly cannot be reached, so the
 * readback step never blocks. Stays silent for a reading-time pause when no such voice exists.
 */
export async function speakWithBrowser(text: string, lang: Lang = 'en'): Promise<void> {
  stopPlayback()
  const readingTime = 900 + text.length * 45
  const synth = typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis
  const voices = synth?.getVoices() ?? []
  const speaks = (code: string) => {
    const fit = voices.filter((v) => v.lang.replace('_', '-').startsWith(code))
    return fit.find((v) => /google/i.test(v.name)) ?? fit[0]
  }
  // An English voice cannot read Hindi letters, so then it is better to stay silent.
  const voice = lang === 'hi' ? speaks('hi')
    : (speaks('en-IN') ?? (lang === 'hinglish' ? speaks('hi') : undefined) ?? speaks('en') ?? speaks('hi'))
  await new Promise<void>((resolve) => {
    // Some browsers never fire `end`, so a timer always finishes the wait.
    const timer = setTimeout(resolve, voice ? readingTime * 2.5 : readingTime)
    const finish = () => {
      clearTimeout(timer)
      resolve()
    }
    stopSound = () => {
      synth?.cancel()
      finish()
    }
    if (!synth || !voice) return
    const line = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang
    line.onend = finish
    line.onerror = finish
    synth.speak(line)
  })
}
