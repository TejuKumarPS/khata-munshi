import { api } from '../api'
import { playBase64, speakWithBrowser } from '../audio'
import type { Lang } from './lang'
import { mark } from './timing'

/**
 * Reads text aloud with Amazon Polly, or with the browser voice when Polly cannot be used.
 * @param name the customer in the sentence, so the voice can pause after it
 */
export async function say(
  text: string, stillWanted: () => boolean = () => true, name?: string, lang: Lang = 'en',
): Promise<void> {
  let audio = ''
  try {
    audio = (await api.speak(text, name, lang)).audio_base64
  } catch {
    // Fall through to the browser voice.
  }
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
