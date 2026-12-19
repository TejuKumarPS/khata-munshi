import { describe, expect, it } from 'vitest'
import type { Backend, InterpretResponse } from './lib/types'
import { readAmount } from './lib/read'
import { createMockBackend } from './mock'

const fresh = () => createMockBackend({ pace: 0 })

async function save(api: Backend, r: InterpretResponse) {
  if (r.status !== 'ready') throw new Error(`expected ready, got ${r.status}`)
  return api.saveEntry({
    action: r.action,
    customer_id: r.customer.id,
    amount: r.amount ?? undefined,
    note: r.note,
    transcript: r.transcript,
    entry_id: r.target_entry?.entry_id,
  })
}

describe('demo shop seed', () => {
  it('matches the numbers in the master roadmap', async () => {
    const api = fresh()
    const ledger = await api.getLedger()
    expect(ledger.customers).toHaveLength(12)
    expect(ledger.total_due).toBe(4515)
    const { reminders } = await api.getReminders()
    expect(reminders.map((r) => r.customer_id).sort()).toEqual(['c001', 'c002', 'c006', 'c008', 'c011'])
    expect(reminders.reduce((s, r) => s + r.balance, 0)).toBe(3740)
    const seen = Object.fromEntries(
      ledger.customers.map((c) => [c.customer_id, [c.balance, c.days_since_last_entry]]),
    )
    expect(seen).toEqual({
      c001: [450, 9], c002: [1200, 15], c003: [300, 3], c004: [0, 6], c005: [180, 1], c006: [640, 11],
      c007: [0, 12], c008: [950, 8], c009: [220, 2], c010: [0, 3], c011: [500, 20], c012: [75, 4],
    })
  })
})

describe('amounts', () => {
  it.each([
    ['do sau', 200], ['ek sau pachaas', 150], ['paanch sau rupaye', 500], ['200', 200],
    ['1,200 rupaye', 1200], ['do hazaar paanch sau', 2500], ['दो सौ', 200], ['sau rupaye', 100],
  ])('%s is %i', (text, amount) => expect(readAmount(text)).toBe(amount))

  it('returns null without a number', () => expect(readAmount('Ramesh aaya tha')).toBeNull())
})

describe('demo script', () => {
  it('scenes 1 to 3: asks which Ramesh, then saves', async () => {
    const api = fresh()
    const r = await api.interpret('Ramesh ne do sau ka udhaar liya')
    if (r.status !== 'needs_choice') throw new Error(r.status)
    expect(r.candidates.map((c) => c.balance_after)).toEqual([650, 1400])
    const pick = await api.interpretChoice('dairy wala', r.candidates)
    expect(pick).toEqual({ status: 'chosen', customer_id: 'c001' })
    expect(await api.interpretYesNo('haan')).toEqual({ status: 'yes' })
    const saved = await api.saveEntry({ action: 'credit', customer_id: 'c001', amount: 200, transcript: '' })
    expect(saved.balance).toBe(650)
  })

  it('scenes 4 and 6: payment, then correction keeps the old entry voided', async () => {
    const api = fresh()
    const paid = await save(api, await api.interpret('Aslam ne paanch sau rupaye wapas diye'))
    expect(paid.balance).toBe(140)
    const fix = await api.interpret('Aslam ki pehle wali entry galat thi, teen sau likho')
    expect(fix).toMatchObject({
      status: 'ready', action: 'change_amount', amount: 300, balance_after: 340,
      target_entry: { amount: 500 },
    })
    expect((await save(api, fix)).balance).toBe(340)
    const { entries } = await api.getEntries('c006')
    expect(entries.slice(0, 2).map((e) => [e.amount, e.voided])).toEqual([[300, false], [500, true]])
  })

  it('scene 5: answers a balance question', async () => {
    const r = await fresh().interpret('Vikram ka kitna baaki hai')
    expect(r).toMatchObject({ status: 'answer', balance: 950 })
  })

  it('scene 7: keeps the note', async () => {
    const r = await fresh().interpret('Sunita ne ek sau pachaas ka udhaar liya, chai patti')
    expect(r).toMatchObject({ status: 'ready', amount: 150, note: 'chai patti', balance_after: 450 })
  })

  it('scene 8: offers a new customer', async () => {
    const r = await fresh().interpret('naya customer Rohit sau rupaye udhaar')
    expect(r).toMatchObject({ status: 'needs_new_customer', new_customer_name: 'Rohit', amount: 100 })
  })

  it('is honest about sentences it cannot read', async () => {
    const api = fresh()
    expect((await api.interpret('aaj bahut thand hai')).status).toBe('unclear')
    expect((await api.interpret('Sunita ne udhaar liya')).status).toBe('unclear')
  })

  it('resets to the seed shop', async () => {
    const api = fresh()
    await save(api, await api.interpret('Aslam ne paanch sau rupaye wapas diye'))
    expect((await api.getLedger()).total_due).toBe(4015)
    await api.resetDemo()
    expect((await api.getLedger()).total_due).toBe(4515)
  })
})
