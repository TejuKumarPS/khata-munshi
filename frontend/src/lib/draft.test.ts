import { describe, expect, it } from 'vitest'
import { overpaid, withoutExtra, type Draft } from './draft'

const ramesh = { id: 'c1', name: 'Ramesh', description: 'dairy wala' }
const pooja = { id: 'c2', name: 'Pooja', description: '' }
const draft = (d: Partial<Draft>): Draft => ({
  action: 'payment', customer: ramesh, amount: 1000, note: '', transcript: '', target: null, balanceAfter: -50, more: [],
  requestId: 'r', lang: 'en', text: '', ...d,
})

describe('giving more than they owe', () => {
  it('950 owed and 1000 given', () => {
    const d = draft({})
    const over = overpaid(d)!
    expect(over).toMatchObject({ due: 950, gave: 1000, extra: 50 })
    expect(withoutExtra(d, over)).toMatchObject({ amount: 950, balanceAfter: 0 })
    expect(overpaid({ ...d, kept: ['c1'] })).toBeNull()
  })
  it('is not asked about when it is exact, on credit, or said to be advance', () => {
    expect(overpaid(draft({ balanceAfter: 0 }))).toBeNull()
    expect(overpaid(draft({ action: 'credit' }))).toBeNull()
    expect(overpaid(draft({ transcript: 'Ramesh ne 1000 advance diya' }))).toBeNull()
    expect(overpaid(draft({ balanceAfter: null }))).toBeNull()
  })
  it('someone who owed nothing', () => {
    const d = draft({ amount: 100, balanceAfter: -150 })
    const over = overpaid(d)!
    expect(over).toMatchObject({ due: 0, extra: 100 })
    expect(withoutExtra(d, over)).toBeNull()
  })
  it('took 100 and gave 150, with nothing owed before', () => {
    const d = draft({ action: 'credit', amount: 100, more: [{ action: 'payment', amount: 150, note: '' }] })
    const over = overpaid(d)!
    expect(over).toMatchObject({ due: 100, extra: 50, at: 1 })
    expect(withoutExtra(d, over)).toMatchObject({ action: 'credit', amount: 100, balanceAfter: 0, more: [{ amount: 100 }] })
  })
  it('two people, and only the second gave too much', () => {
    const d = draft({
      amount: 100, balanceAfter: 20, more: [{ action: 'payment', amount: 60, note: '', customer: pooja, balance_after: -10 }],
    })
    const over = overpaid(d)!
    expect(over).toMatchObject({ customer: pooja, due: 50, extra: 10, at: 1 })
    expect(withoutExtra(d, over)).toMatchObject({ amount: 100, balanceAfter: 20, more: [{ amount: 50, balance_after: 0 }] })
  })
})
