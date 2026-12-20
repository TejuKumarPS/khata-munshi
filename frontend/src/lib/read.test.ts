import { describe, expect, it } from 'vitest'
import table from '../../../eval/test_C.csv?raw'
import { silenceDetector } from '../audio'
import { createMockBackend } from '../mock'
import { TEST_SHOP } from '../test-shop'
import { latin } from './names'
import { checked, readAmount, readChoice, readSentence, readAmountAnswer, readOverpay, readYesNo } from './read'

const shop = createMockBackend({ pace: 0, shop: TEST_SHOP })
const read = async (text: string) => {
  const { customers } = await shop.getLedger()
  const r = await readSentence(text, customers, async (id) => (await shop.getEntries(id)).entries)
  const who = r.status === 'needs_choice' ? r.candidates.map((c) => c.id).join(';')
    : r.status === 'needs_new_customer' ? r.new_customer_name
    : 'customer' in r ? r.customer?.id : ''
  return [r.status, 'action' in r ? r.action : '', who, 'amount' in r ? r.amount : null]
}

describe('amounts', () => {
  it.each([
    ['dedh sau', 150], ['dhai sau', 250], ['saade chaar sau', 450], ['sava sau', 125], ['paune do sau', 175],
    ['ek sau pachees', 125], ['two hundred and fifty', 250], ['twenty five rupees', 25], ['2k', 2000],
    ['₹500', 500], ['Rs.500/-', 500], ['500rs', 500], ['200.00', 200], ['५०० रुपये', 500], ['डेढ़ सौ', 150],
    ['do hazaar', 2000], ['200 likh do', 200], ['likh do 200', 200], ['do sau saath', 260],
    ['2 kg cheeni 90 rupaye', 90],
  ])('%s is %i', (text, amount) => expect(readAmount(text)).toBe(amount))

  it.each(['200 300', '12.50', 'likh do', 'ke saath', 'dedh rupaye', '0', '1000000'])(
    'will not guess from "%s"', (text) => expect(readAmount(text)).toBeNull())
})

describe('sentences', () => {
  it.each<[string, (string | number | null)[]]>([
    ['Ramesh took 500', ['needs_choice', 'credit', 'c001;c002', 500]],
    ['Ramesh took 200 on credit', ['needs_choice', 'credit', 'c001;c002', 200]],
    ['Aslam paid back 500', ['ready', 'payment', 'c006', 500]],
    ['How much does Vikram owe?', ['answer', '', 'c008', null]],
    ['sunita took 150 on credit', ['ready', 'credit', 'c003', 150]],
    ['Ramesh dairy wala took 500', ['ready', 'credit', 'c001', 500]],
    ['Aslam gave 200', ['ready', 'payment', 'c006', 200]],
    ['gave Aslam 200', ['ready', 'credit', 'c006', 200]],
    ['Aslam ko 200 diye', ['ready', 'credit', 'c006', 200]],
    ['Aslam ne 200 diye', ['ready', 'payment', 'c006', 200]],
    ['Received 200 from Aslam', ['ready', 'payment', 'c006', 200]],
    ['Aslam ne dukaan se 200 ka saamaan liya', ['ready', 'credit', 'c006', 200]],
    ['Change Aslam last entry from 240 to 300', ['ready', 'change_amount', 'c006', 300]],
    ['Cancel the last entry of Aslam', ['ready', 'cancel_last', 'c006', null]],
    ['Rohit Verma took 100', ['needs_new_customer', 'credit', 'Rohit Verma', 100]],
    ['असलम ने दो सौ का उधार लिया', ['ready', 'credit', 'c006', 200]],
    ['विक्रम का कितना बाकी है', ['answer', '', 'c008', null]],
  ])('%s', async (text, want) => expect(await read(text)).toEqual(want))

  it.each([
    'Aslam did not take 200', "Aslam didn't pay 200", 'Aslam 200', 'Aslam took 200 300', 'Aslam took rice',
    'Aslam and Sunita took 200', 'He took 200', 'Cancel the 999 entry of Aslam', 'Rohit paid 100', '', 'hello',
  ])('asks again for "%s"', async (text) => expect((await read(text))[0]).toBe('unclear'))
})

describe('our own test sentences, eval/test_C.csv', () => {
  const rows = table.trim().split(/\r?\n/).slice(1).map((line) => {
    const [, quoted, plain, rest = ''] = /^(?:"([^"]*)"|([^,]*)),(.*)$/.exec(line) ?? []
    const [status, action, ids, , amount] = rest.split(',')
    return { text: quoted ?? plain ?? '', status, action, ids, amount }
  })
  it.each(rows)('$text', async ({ text, status, action, ids, amount }) => {
    const [gotStatus, gotAction, who, gotAmount] = await read(text)
    expect([gotStatus, gotAction]).toEqual([status, action])
    if (amount) expect(gotAmount).toBe(Number(amount))
    if (ids) expect(String(who).split(';').sort()).toEqual(ids.split(';').sort())
  })
})

describe('which one', () => {
  const two = [
    { id: 'c001', name: 'Ramesh', description: 'dairy wala' },
    { id: 'c002', name: 'Ramesh', description: 'bhaiya, B-block' },
  ]
  it.each([['dairy wala', 'c001'], ['B block', 'c002'], ['pehle wala', 'c001'], ['the second one', 'c002']])(
    '%s', (text, id) => expect(readChoice(text, two)).toEqual({ status: 'chosen', customer_id: id }))
  it('asks again when neither fits', () => expect(readChoice('wala', two)).toEqual({ status: 'unclear' }))
})

describe('two entries in one sentence', () => {
  const two = async (text: string) => {
    const { customers } = await shop.getLedger()
    const r = await readSentence(text, customers, async () => [])
    if (!('more' in r) || !r.more) return r.status
    const who = r.status === 'needs_new_customer' ? r.new_customer_name : r.status === 'ready' ? r.customer.name : 'which'
    return [who, 'action' in r && r.action, r.amount, ...r.more.flatMap((m) => [m.customer?.name ?? '', m.action, m.amount])]
  }
  it.each<[string, unknown]>([
    ['Kiran ne 100 ka saamaan liya aur 50 diye', ['Kiran', 'credit', 100, '', 'payment', 50]],
    ['किरण ने 100 का सामान लिया और 50 दिए', ['Kiran', 'credit', 100, '', 'payment', 50]],
    ['Sunita took 100 and paid back 50', ['Sunita', 'credit', 100, '', 'payment', 50]],
    ['Sunita took 100 and gave 50', ['Sunita', 'credit', 100, '', 'payment', 50]],
    ['Ramesh took 100 and paid 50', ['which', 'credit', 100, '', 'payment', 50]],
    ['Sunita took 100 and Aslam paid 50', ['Sunita', 'credit', 100, 'Aslam', 'payment', 50]],
    ['Sunita took 100 and Meena paid 50', 'unclear'],
    ['Sunita took 100 and 50', 'unclear'],
    ['Sunita took dal and paid 50', 'unclear'],
    ['Sunita took 100 and how much does Aslam owe', 'unclear'],
  ])('%s', async (text, want) => expect(await two(text)).toEqual(want))

  it('works out the balance after both', async () => {
    const { customers } = await shop.getLedger()
    const r = await readSentence('Sunita took 100 and paid back 50', customers, async () => [])
    expect(r.status === 'ready' && r.balance_after).toBe(350)
  })
})

describe('names in Hindi letters', () => {
  it.each([['किरण', 'Kiran'], ['रमेश', 'Ramesh'], ['विक्रम', 'Vikram'], ['राम शर्मा', 'Ram Sharma'], ['Kiran', 'Kiran'], ['McDonald', 'McDonald']])(
    '%s is %s', (hindi, english) => expect(latin(hindi)).toBe(english))
  it('are saved in English letters', async () =>
    expect(await read('अभिषेक ने 990 का तेल लिया')).toEqual(['needs_new_customer', 'credit', 'Abhishek', 990]))
})

describe('yes or no', () => {
  it.each([
    'Yes', 'yes, save it', 'haan', 'हाँ', 'haan kar do', 'theek hai', 'ok', 'save it', 'likh do', 'कर दो',
  ])('%s is yes', (text) => expect(readYesNo(text, 'credit').status).toBe('yes'))
  it.each(['No', 'nahi', 'नहीं', "don't save it", 'cancel', 'mat karo', 'galat hai'])(
    '%s is no', (text) => expect(readYesNo(text, 'credit').status).toBe('no'))
  it.each(['', 'yes no', 'How', 'do you know what Ramesh said about yes', 'nahi nahi theek hai'])(
    'asks about "%s"', (text) => expect(readYesNo(text, 'credit').status).toBe('unclear'))
  it('knows that "remove it" is a yes to removing', () => {
    expect(readYesNo('hata do', 'cancel_last').status).toBe('yes')
    expect(readYesNo('cancel it', 'cancel_last').status).toBe('yes')
    expect(readYesNo('no', 'cancel_last').status).toBe('no')
  })
})

describe('which one, misheard', () => {
  const two = [
    { id: 'c001', name: 'Ramesh', description: 'dairy wala', description_hi: 'डेयरी वाला' },
    { id: 'c002', name: 'Ramesh', description: 'bhaiya, B-block', description_hi: 'भैया, बी-ब्लॉक' },
  ]
  it.each([['Deri Bala', 'c001'], ['डेयरी वाला', 'c001'], ['डेरी वाले', 'c001'], ['bhaiyya', 'c002'], ['भैया', 'c002'], ['B blok', 'c002'], ['दूसरा वाला', 'c002'], ['Deep lock', 'c002']])(
    '%s', (text, id) => expect(readChoice(text, two)).toEqual({ status: 'chosen', customer_id: id }))
  it.each(['How', 'Ramesh'])('asks about "%s"', (text) => expect(readChoice(text, two).status).toBe('unclear'))
})

describe('noticing the end of a sentence', () => {
  /** [loudness, milliseconds] pairs, and when it stops, if it does. */
  const stopsAt = (...parts: [number, number][]) => {
    const ear = silenceDetector(1200)
    let t = 0
    for (const [level, ms] of parts) {
      for (let i = 0; i < ms; i += 40) {
        t += 40
        if (ear.hear(level)) return t
      }
    }
    return null
  }
  it('waits for speech, then for a silence', () => {
    expect(stopsAt([0.001, 4000])).toBeNull()
    expect(stopsAt([0.001, 600], [0.1, 1200], [0.001, 3000])).toBe(3000)
  })
  it('lets a short pause pass', () =>
    expect(stopsAt([0.1, 900], [0.001, 900], [0.1, 900], [0.001, 1200])).toBe(3960))
  it('works in a noisy shop', () => expect(stopsAt([0.03, 600], [0.2, 1200], [0.03, 3000])).toBe(3000))
  it('hears a one-word answer, and ends it quickly', () => {
    const ear = silenceDetector(650, 80)
    let t = 0
    const until = (level: number, ms: number) => {
      for (let i = 0; i < ms; i += 40) {
        t += 40
        if (ear.hear(level)) return true
      }
      return false
    }
    expect([until(0.001, 600), until(0.1, 160), until(0.001, 2000)]).toEqual([false, false, true])
    expect(t).toBeLessThan(1500)
    expect(ear.spoke()).toBe(true)
  })
  it('takes no notice of a knock', () => expect(stopsAt([0.001, 300], [0.3, 60], [0.001, 4000])).toBeNull())
  it('does not call a dead meter silence', () => {
    const ear = silenceDetector(1200)
    ear.hear(0)
    expect(ear.spoke()).toBe(true)
    ear.hear(0.001)
    expect(ear.spoke()).toBe(false)
  })
})

describe('the answer to "How much?"', () => {
  it.each([
    ['ten', 10], ['Ten.', 10], ['Vast.', 10], ['Puchas.', 50], ['end', 10], ['End.', 10], ['das', 10], ['दस', 10], ['10', 10], ['₹10', 10], ['10 rupees', 10],
    ['pachas', 50], ['pachaas rupaye', 50], ['पचास', 50], ['dedh sau', 150], ['do sau', 200], ['do so', 200], ['1,200', 1200],
    ['1, 0', 10], ['10, 1, 0, 10', 10], ['1 5 0', 150], ['two hundred', 200], ['poora de diya', 'all'], ['everything', 'all'],
    ['', null], ['haan', null], ['ten or twenty', null], ['Ramesh', null], ['0', null],
  ])('%s', (text, want) => expect(readAmountAnswer(text)).toBe(want))
})

describe('the answer to "Did you give 50 back?"', () => {
  it.each([
    ['haan', 'yes'], ['yes', 'yes'], ['wapas de diye', 'back'], ['haan wapas diye', 'back'], ['gave it back', 'back'], ['वापस दे दिए', 'back'],
    ['rakh lo', 'keep'], ['agli baar', 'keep'], ['next time', 'keep'], ['nahi, agli baar ke liye rakh lo', 'keep'], ['अगली बार', 'keep'],
    ['nahi', 'no'], ['no', 'no'], ['nahi wapas nahi diye', 'no'], ['Ramesh', null], ['', null],
  ])('%s', (text, want) => expect(readOverpay(text)).toBe(want))
})

describe('checking the AI', () => {
  const check = async (text: string, change: object) => {
    const { customers } = await shop.getLedger()
    const own = () => readSentence(text, customers, async (id) => (await shop.getEntries(id)).entries)
    const r = await checked({ ...(await own()), ...change } as Awaited<ReturnType<typeof own>>, text, own)
    return 'amount' in r ? [r.amount, r.status === 'ready' && r.more?.[0]?.amount] : r.status
  }
  it('corrects a misread amount', async () => {
    expect(await check('Kamla sabzi wali ke naam do sau saath ka atta likho', { amount: 270 })).toEqual([260, undefined])
    expect(await check('Geeta ki last entry galat hai, dhai sau nahi dedh sau tha', { amount: 1500 })).toEqual([150, undefined])
  })
  it('puts back the half that was left out', async () =>
    expect(await check('Sunita took 100 and paid back 50', { more: undefined, amount: 50, action: 'payment' })).toEqual([100, 50]))
  it('leaves a right answer alone', async () =>
    expect(await check('Sunita took 200', { note: 'rice' })).toEqual([200, undefined]))
})
