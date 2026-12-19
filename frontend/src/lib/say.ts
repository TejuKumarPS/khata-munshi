import { api } from '../api'
import { playBase64, speakWithBrowser } from '../audio'
import type { Lang } from './lang'
import { mark } from './timing'

/** The latest lines, so a repeated one plays at once. Only in memory. */
const MAX_KEPT = 40
const kept = new Map<string, Promise<string>>()

/** The sound for a line from Amazon Polly. Asking early means no wait when it is time to say it. */
export function prepare(text: string, name?: string, lang: Lang = 'en'): Promise<string> {
  const key = `${lang}|${text}`
  const ready = kept.get(key)
  if (ready) return ready
  const audio = api.speak(text, name, lang).then((r) => r.audio_base64)
  kept.set(key, audio)
  audio.catch(() => kept.delete(key))
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
  return audio
}

/**
 * Reads text aloud with Amazon Polly, or with the browser voice when Polly cannot be used.
 * @param name the customer in the sentence, so the voice can pause after it
 */
export async function say(
  text: string, stillWanted: () => boolean = () => true, name?: string, lang: Lang = 'en',
): Promise<void> {
  // Without Polly the browser voice is used.
  const audio = await prepare(text, name, lang).catch(() => '')
  if (!stillWanted()) return
  mark('voice starts')
  if (audio) {
    try {
      await playBase64(audio)
      return
    } catch {
      if (!stillWanted()) return
    }
  }
  await speakWithBrowser(text, lang)
}
