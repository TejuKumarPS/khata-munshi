import { describe, expect, it } from 'vitest'
import {
  already, askPhone, daySummary, newCustomer, owes, readback, readbackAll, savedNow, saveToOwner, spokenAs, unclear, whichOne,
} from './sentences'

const ramesh = { name: 'Ramesh', description: 'dairy wala' }
const mohan = { name: 'Mohan', description: '' }
const target = { entry_id: 'e1', type: 'credit' as const, amount: 300, ts: '' }

describe('what the app says', () => {
  it.each([
    [readback({ action: 'credit', customer: { name: 'Abhishek', description: '' }, amount: 990, target: null, note: 'oil' }),
      'Got it. Abhishek took 990 rupees of oil on credit. Shall I save it?'],
    [readback({ action: 'credit', customer: ramesh, amount: 200, target: null }),
      'Got it. Ramesh, dairy wala, took 200 rupees on credit. Shall I save it?'],
    [readback({ action: 'payment', customer: mohan, amount: 1, target: null }), 'Okay, Mohan paid back 1 rupee. Save it?'],
    [readback({ action: 'change_amount', customer: mohan, amount: 200, target }),
      "Change Mohan's last entry from 300 to 200 rupees?"],
    [readback({ action: 'cancel_last', customer: mohan, amount: null, target }), "Remove Mohan's last entry of 300 rupees?"],
    [whichOne('Ramesh', ['dairy wala', 'bhaiya, B-block']), 'Which Ramesh: the dairy one, or the one from B-block?'],
    [whichOne('Ramesh', ['tailor', 'tailor']), 'Which Ramesh: tailor, or tailor?'],
    [whichOne('Ramesh', ['', '']), 'Which Ramesh?'],
    [askPhone('Abhishek'), "Abhishek's new here. Want to add their number?"],
    [newCustomer('Karan', [{ action: 'credit', amount: 250 }]), "Karan's new here. Add them with 250 rupees on credit?"],
    [savedNow({ name: 'Abhishek', description: '' }, 990), 'Done. Abhishek owes 990 rupees now.'],
    [savedNow(mohan, 0), "Done. Mohan's all settled."],
    [owes(ramesh, 100000), 'Ramesh, dairy wala, owes 100000 rupees in total.'],
    [owes(mohan, -50), 'Mohan has paid 50 rupees in advance.'],
  ])('%s', (said, want) => expect(said).toBe(want))

  it('says two entries in one sentence', () => {
    const took = { action: 'credit' as const, customer: mohan, amount: 100, note: 'groceries' }
    const paid = { action: 'payment' as const, customer: mohan, amount: 50 }
    expect(readbackAll([took, paid])).toBe('Got it. Mohan took 100 rupees of groceries and paid back 50. Shall I save it?')
    expect(readbackAll([{ ...took, note: '' }, { ...paid, customer: ramesh }]))
      .toBe('Got it. Mohan took 100 rupees and Ramesh, dairy wala, paid back 50 rupees. Shall I save it?')
  })

  it('leaves out a long note', () =>
    expect(readback({ action: 'credit', customer: mohan, amount: 90, target: null, note: 'two big bags of rice' }))
      .toBe('Got it. Mohan took 90 rupees on credit. Shall I save it?'))

  it('gives the description only when two people share a name', () => {
    expect(spokenAs(ramesh, [ramesh, { name: 'ramesh ' }])).toEqual(ramesh)
    expect(spokenAs(ramesh, [ramesh, mohan]).description).toBe('')
  })

  it('stays short', () => {
    const all = [unclear, already('Mohan'), saveToOwner('Mohan', 250), ...daySummary(500, 300, 4515).split('. ')]
    for (const s of all) expect(s.split(' ').length).toBeLessThanOrEqual(15)
  })
})
