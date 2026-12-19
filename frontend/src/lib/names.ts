/** Writes Hindi-letter names in English letters: किरण is Kiran. The same rules as backend/shared/names.py. */
const pairs = (from: string, to: string) => {
  const latin = to.split(' ')
  return new Map(from.split(' ').map((letter, i) => [letter, latin[i] ?? '']))
}
const CONSONANTS = pairs(
  'क ख ग घ ङ च छ ज झ ञ ट ठ ड ढ ण त थ द ध न प फ ब भ म य र ल व श ष स ह ळ',
  'k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h l',
)
const VOWELS = pairs('अ आ इ ई उ ऊ ऋ ए ऐ ओ औ ऑ', 'a a i i u u ri e ai o au o')
const SIGNS = pairs('ा ि ी ु ू ृ े ै ो ौ ॉ', 'a i i u u ri e ai o au o')

function word(hindi: string): string {
  const parts: { c: string; v: string; unwritten: boolean }[] = []
  for (const ch of hindi.normalize('NFD').replace(/\u093c/g, '').replace(/ज्ञ/g, 'ग्य')) {
    const last = parts.at(-1)
    const consonant = CONSONANTS.get(ch)
    const vowel = VOWELS.get(ch)
    const sign = SIGNS.get(ch)
    if (consonant) parts.push({ c: consonant, v: 'a', unwritten: true })
    else if (vowel) parts.push({ c: '', v: vowel, unwritten: false })
    else if (last && sign) Object.assign(last, { v: sign, unwritten: false })
    else if (last && ch === '\u094d') Object.assign(last, { v: '', unwritten: false })
    else if (last && (ch === '\u0901' || ch === '\u0902')) Object.assign(last, { v: `${last.v}n`, unwritten: false })
  }
  // Hindi drops the unwritten "a" at the end of a word, and between two fuller sounds.
  for (let i = parts.length - 1; i > 0; i--) {
    const here = parts[i]
    const next = parts[i + 1]
    if (here?.unwritten && parts[i - 1]?.v && (!next || next.v)) here.v = ''
  }
  return parts.map(({ c, v }) => c + v).join('')
}

/** English letters only. Text without Hindi letters comes back as it was. */
export const latin = (text: string): string =>
  /[\u0900-\u097f]/.test(text)
    ? text.replace(/[\u0900-\u097f]+/g, word).replace(/(^|\s)[a-z]/g, (x) => x.toUpperCase())
    : text
