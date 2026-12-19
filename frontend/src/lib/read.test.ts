import { describe, expect, it } from 'vitest'
import table from '../../../eval/test_C.csv?raw'
import { createMockBackend } from '../mock'
import { readAmount, readChoice, readSentence } from './read'

const shop = createMockBackend({ pace: 0 })
const read = async (text: string) => {
  const { customers } = await shop.getLedger()
  const r = await readSentence(text, customers, async (id) => (await shop.getEntries(id)).entries)
  const who = r.status === 'needs_choice' ? r.candidates.map((c) => c.id).join(';')
    : r.status === 'needs_new_customer' ? r.new_customer_name
    : 'customer' in r ? r.customer.id : ''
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
