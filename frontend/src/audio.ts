/** Recording and playback. Follows the reference code in the Person C roadmap. */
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
}

export interface Recording {
  /** Resolves when the clip is complete, whether by stop() or by the time limit. */
  done: Promise<Clip>
  stop: () => void
}

let ctx: AudioContext | undefined
let analyser: AnalyserNode | undefined
let samples: Uint8Array<ArrayBuffer> | undefined
let stopSound: (() => void) | undefined

function context(): AudioContext {
  ctx ??= new AudioContext()
  return ctx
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

export async function startRecording(maxMs = 15_000): Promise<Recording> {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) throw new MicError('mic_missing')
  let mic: MediaStream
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
  node.fftSize = 512
  source.connect(node)
  analyser = node
  samples = new Uint8Array(node.fftSize)

  const type = pickType()
  const rec = new MediaRecorder(mic, type ? { mimeType: type } : undefined)
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const stop = () => {
    if (rec.state === 'recording') rec.stop()
  }
  const done = new Promise<Clip>((resolve) => {
    rec.onstop = () => {
      clearTimeout(timer)
      mic.getTracks().forEach((t) => t.stop())
      source.disconnect()
      if (analyser === node) analyser = undefined
      const mime = rec.mimeType || 'audio/webm'
      resolve({ blob: new Blob(chunks, { type: mime }), ext: mime.includes('mp4') ? 'mp4' : 'webm' })
    }
  })
  rec.start()
  const timer = setTimeout(stop, maxMs)
  return { done, stop }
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
  await new Promise<void>((resolve) => {
    const src = context().createBufferSource()
    src.buffer = buffer
    src.connect(context().destination)
    src.onended = () => resolve()
    stopSound = () => src.stop()
    src.start()
  })
}

/**
 * The browser's own voice: Indian English first, then any English, then Hindi. Used in sample mode and when Polly cannot be reached, so the
 * readback step never blocks. Stays silent for a reading-time pause when no such voice exists.
 */
export async function speakWithBrowser(text: string): Promise<void> {
  stopPlayback()
  const readingTime = 900 + text.length * 45
  const synth = typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis
  const voices = synth?.getVoices() ?? []
  const speaks = (lang: string) => voices.find((v) => v.lang.replace('_', '-').startsWith(lang))
  const voice = speaks('en-IN') ?? speaks('en') ?? speaks('hi')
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
