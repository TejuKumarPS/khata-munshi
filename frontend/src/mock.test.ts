import { describe, expect, it } from 'vitest'
import type { Backend, InterpretResponse } from './lib/types'
import { readAmount } from './lib/read'
import { createMockBackend } from './mock'
import { TEST_SHOP } from './test-shop'

const fresh = () => createMockBackend({ pace: 0, shop: TEST_SHOP })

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

describe('sample shop', () => {
  const load = (when: string) => createMockBackend({ pace: 0, now: () => Date.parse(when) })

  it.each(['2026-12-20T12:00:00Z', '2026-12-31T20:00:00Z', '2027-01-01T01:00:00Z', '2027-03-01T09:00:00Z'])(
    'looks like a busy shop on %s', async (when) => {
      const api = load(when)
      const { customers } = await api.getLedger()
      expect(customers).toHaveLength(18)
      expect(customers.filter((c) => c.phone)).toHaveLength(9)
      expect(customers[0]).toMatchObject({ name: 'Gurpreet', balance: 4480 })
      expect(customers.filter((c) => c.name === 'Suresh').map((c) => c.description).sort()).toEqual(['auto driver', 'tailor near temple'])
      expect(customers.filter((c) => c.balance < 0).map((c) => [c.name, c.balance])).toEqual([['Mary', -60]])
      const late = customers.filter((c) => c.overdue)
      expect(late.map((c) => c.name)).toEqual(['Harish', 'Iqbal', 'Manju', 'Shanta'])
      expect(Math.min(...late.map((c) => c.days_since_last_entry))).toBeGreaterThanOrEqual(21)
      expect(Math.min(...customers.map((c) => c.days_since_last_entry))).toBe(0)
      if (when.includes('T12')) expect(customers.find((c) => c.name === 'Gurpreet')?.days_since_last_entry).toBe(1)
      for (const c of customers) {
        const { entries } = await api.getEntries(c.customer_id)
        expect(entries.every((e) => Date.parse(e.ts) <= Date.parse(when))).toBe(true)
        expect(entries.reduce((sum, e) => sum + (e.type === 'credit' ? e.amount : -e.amount), 0)).toBe(c.balance)
      }
    })

  it('has people who clear their khata on the 1st', async () => {
    const api = load('2026-12-20T12:00:00Z')
    for (const id of ['c007', 'c008', 'c010']) {
      const { entries } = await api.getEntries(id)
      const paid = entries.filter((e) => e.type === 'payment')
      expect(paid.map((e) => e.ts)).toEqual(['2026-12-01T02:15:00.000Z', '2026-11-01T02:15:00.000Z'])
    }
  })

  it('has no one from the old sample', async () => {
    const names = (await load('2026-12-20T12:00:00Z').getLedger()).customers.map((c) => c.name)
    for (const old of ['Ramesh', 'Sunita', 'Aslam', 'Vikram']) expect(names).not.toContain(old)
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
