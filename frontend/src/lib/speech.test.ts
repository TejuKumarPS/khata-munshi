import { describe, expect, it } from 'vitest'
import { languageOf, voiceOf } from './lang'
import { checked, readChoice } from './read'
import { speech } from './speech'

const priya = { name: 'प्रिया', description: '' }
const deepak = { name: 'Deepak', description: '' }
const sunita = { name: 'Sunita', description: '' }

describe('the language to answer in', () => {
  it.each([
    ['Ramesh took 200', 'english', 'en'],
    ['सुनीता ने दो सौ दिए', 'hindi', 'hi'],
    ['Kiran ने 100 का सामान लिया', '', 'hi'],
    ['Kiran ne sau rupaye diye', '', 'hinglish'],
    ['Aslam udhaar do sau', 'Hindi', 'hinglish'],
    ['Kiran ka 100', 'telugu', 'en'],
  ])('%s', (text, heard, lang) => expect(languageOf(text, heard)).toBe(lang))
  it('says numbers in Hindi in a Hinglish sentence too', () =>
    expect((['hi', 'en', 'hinglish'] as const).map(voiceOf)).toEqual(['hi-IN', 'en-IN', 'hi-IN']))
})

describe('sentences of our own in Hindi', () => {
  it.each([
    [speech('hi').readback({ action: 'payment', customer: priya, amount: 180, target: null }), 'अच्छा जी, प्रिया ने 180 रुपये वापस दिए। सेव कर दूँ?'],
    [speech('hinglish').readback({ action: 'credit', customer: sunita, amount: 50, target: null, note: 'Lays' }),
      'Achha ji, Sunita ne 50 rupaye ka Lays liya. Save kar doon?'],
    [speech('hinglish').readbackAll([
      { action: 'credit', customer: sunita, amount: 100 }, { action: 'payment', customer: sunita, amount: 50 },
    ]), 'Achha ji, Sunita ne 100 rupaye ka udhaar liya aur 50 rupaye wapas diye. Save kar doon?'],
    [speech('hi').savedNow(priya, 0), 'हो गया। प्रिया का हिसाब साफ है।'],
    [speech('hinglish').readback({ action: 'credit', customer: sunita, amount: 150, target: null }),
      'Achha ji, Sunita ne dedh sau rupaye ka udhaar liya. Save kar doon?'],
    [speech('en').overpaid(deepak, 950, 1000, 50), 'Deepak owed 950 and gave 1000. Did you give 50 back?'],
    [speech('hinglish').overpaid(deepak, 950, 1000, 50), 'Deepak ko 950 dene the, 1000 diye. 50 wapas diye?'],
    [speech('en').overpaid(deepak, 0, 50, 50), 'Deepak owes nothing, and gave 50. Did you give it back?'],
    [speech('en').howMuch('Kiran', 'credit'), 'How much did Kiran take?'],
    [speech('hinglish').howMuch('Kiran', 'payment'), 'Kiran ne kitne diye?'],
    [speech('hi').owes(priya, -50), 'प्रिया के 50 रुपये जमा हैं।'],
  ])('%s', (said, want) => expect(said).toBe(want))
})

describe('choosing by what they owe', () => {
  const two = [
    { id: 'c001', name: 'Ramesh', description: 'dairy wala', balance: 550 },
    { id: 'c002', name: 'Ramesh', description: 'bhaiya, B-block', balance: 1200 },
  ]
  it.each([
    ['the one who has 1200 rupees debt', 'c002'], ['zyada wala', 'c002'], ['कम वाला', 'c001'], ['the second one', 'c002'],
  ])('%s', (text, id) => expect(readChoice(text, two)).toEqual({ status: 'chosen', customer_id: id }))
  it.each(['the one', 'the one who has 300', 'wo wala'])('asks again after "%s"', (text) =>
    expect(readChoice(text, two).status).toBe('unclear'))
})

it('does not second-guess an answer the assistant has already checked', async () => {
  const r = { status: 'say', text: 'How much?', listen: true, transcript: 'x', lang: 'en' } as const
  expect(await checked(r, 'Sunita took 200', () => Promise.reject(new Error('not needed')))).toBe(r)
})
