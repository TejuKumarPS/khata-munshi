import { describe, expect, it } from 'vitest'
import { createMockBackend } from '../mock'
import { TEST_SHOP } from '../test-shop'
import { normalizePhone, showPhone, takePhone } from './phone'
import { readSentence } from './read'
import { whatsapp } from './sentences'

describe('phone numbers', () => {
  it.each([
    '9876543210', '98765 43210', '098765-43210', '919876543210', '+91 (98765) 43210',
  ])('%s is kept one way', (raw) => expect(normalizePhone(raw)).toBe('+919876543210'))

  it('keeps a number that itself starts with 91', () => expect(normalizePhone('9198765432')).toBe('+919198765432'))

  it.each(['', '12345', '5876543210', '98765432101', 'Ramesh'])('"%s" is refused', (raw) =>
    expect(normalizePhone(raw)).toBeNull())

  it('is shown in two halves', () => expect(showPhone('+919876543210')).toBe('98765 43210'))

  it.each([
    ['Karan 98765 43210 ko 250', '+919876543210'], ['Karan 9 8 7 6 5 4 3 2 1 0 ko 250', '+919876543210'],
    ['करण ९८७६५४३२१० को 250', '+919876543210'], ['Aslam 700 800 9000', null], ['Meena 12345 ko 90', null],
  ])('finds one in "%s"', (text, phone) => expect(takePhone(text).phone).toBe(phone))
})

describe('a new customer', () => {
  const read = (text: string) => readSentence(text, [], async () => [])

  it('with a place and a number', async () =>
    expect(await read('Naya customer Karan Sai building 9876543210 ko 250 rupaye udhaar likho')).toMatchObject({
      status: 'needs_new_customer', new_customer_name: 'Karan', new_customer_description: 'sai building',
      new_customer_phone: '+919876543210', amount: 250,
    }))

  it('without either', async () =>
    expect(await read('Naya customer Meena ko 90 rupaye udhaar do')).toMatchObject({
      status: 'needs_new_customer', new_customer_name: 'Meena', new_customer_description: null,
      new_customer_phone: null, amount: 90,
    }))
})

describe('sample mode', () => {
  const person = { name: 'Karan', name_hi: 'Karan', description: 'Sai building' }

  it('gives back the same customer for the same number', async () => {
    const api = createMockBackend({ pace: 0, shop: TEST_SHOP })
    const first = await api.createCustomer({ ...person, phone: '98765 43210' })
    expect(first.existing).toBe(false)
    const again = await api.createCustomer({ ...person, name: 'Karan Kumar', phone: '+919876543210' })
    expect(again).toEqual({ customer_id: first.customer_id, name: 'Karan', existing: true })
    expect((await api.getLedger()).customers).toHaveLength(13)
  })

  it('does not merge customers without a number', async () => {
    const api = createMockBackend({ pace: 0, shop: TEST_SHOP })
    await api.createCustomer(person)
    expect((await api.createCustomer(person)).existing).toBe(false)
  })

  it('changes a number, but never to someone else’s', async () => {
    const api = createMockBackend({ pace: 0, shop: TEST_SHOP })
    await api.setPhone('c006', '9876543210')
    expect((await api.getLedger()).customers.find((c) => c.customer_id === 'c006')?.phone).toBe('+919876543210')
    await expect(api.setPhone('c008', '9876543210')).rejects.toThrow()
    expect((await api.getReminders()).reminders.find((r) => r.customer_id === 'c006')?.whatsapp_url).toContain('wa.me/919876543210?')
  })
})

describe('WhatsApp', () => {
  it('opens the chat when the number is known', () =>
    expect(whatsapp('Hi & bye', '+919876543210')).toBe('https://wa.me/919876543210?text=Hi%20%26%20bye'))
  it('asks whom to send it to otherwise', () => expect(whatsapp('Hi', null)).toBe('https://wa.me/?text=Hi'))
})
