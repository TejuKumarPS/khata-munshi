/** What the shopkeeper is answered in. Hinglish is Hindi in English letters. The card stays in English. */
export type Lang = 'en' | 'hi' | 'hinglish'

const HINGLISH = new Set(
  `ne ko ka ki ke se hai hain diya diye dia liya liye li le lo do kar karo karna likh likho likhdo aur
  kitna kitne baaki udhaar udhar wapas wala wali wale nahi haan kal aaj poora poore pura pure saara saare sab hata naya
  rupaye rupay rupaiye paise usne uska usko wahi abhi phir mein`.split(/\s+/),
)

/**
 * The same rule as language() in backend/shared/numbers.py, for when the backend did not say.
 * @param heard the language the speech recognition reported, if it was speech
 */
export function languageOf(text: string, heard = ''): Lang {
  const letters = text.match(/\p{L}/gu) ?? []
  const hindi = letters.filter((c) => /\p{Script=Devanagari}/u.test(c)).length
  if (hindi && hindi * 4 >= letters.length) return 'hi'
  const mixed = (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((x) => HINGLISH.has(x)).length >= 2
  return mixed || /^(hindi|urdu|hi|ur)$/i.test(heard) ? 'hinglish' : 'en'
}

/** Kajal reads Hindi in both kinds of letters. Only with hi-IN does she also say "50" in Hindi. */
export const voiceOf = (lang: Lang) => (lang === 'en' ? 'en-IN' : 'hi-IN')
