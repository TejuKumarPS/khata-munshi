import { AddressBookIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { normalizePhone, showPhone } from '../lib/phone'

interface Contact {
  name?: string[]
  tel?: string[]
}
interface ContactsManager {
  select(what: ('name' | 'tel')[], options: { multiple: boolean }): Promise<Contact[]>
}

/** Only Chrome on Android has this, and only over HTTPS. */
const contacts = (): ContactsManager | undefined =>
  'contacts' in navigator && 'ContactsManager' in window ? (navigator.contacts as ContactsManager) : undefined

interface Props {
  id: string
  value: string
  onChange: (value: string) => void
  /** Gets the contact's name when one is picked. */
  onName?: (name: string) => void
  wrong?: string
  optional?: boolean
  disabled?: boolean
}

/** A phone number, typed or picked from the phone's contacts. */
export function PhoneField({ id, value, onChange, onName, wrong, optional, disabled }: Props) {
  const book = contacts()
  const [choices, setChoices] = useState<string[]>([])
  const [trouble, setTrouble] = useState('')

  const put = (phone: string) => {
    setChoices([])
    setTrouble('')
    onChange(phone)
  }
  const pickFrom = async (from: ContactsManager) => {
    setChoices([])
    setTrouble('')
    try {
      const [contact] = await from.select(['name', 'tel'], { multiple: false })
      if (!contact) return
      const found = [...new Set((contact.tel ?? []).map(normalizePhone).filter((p) => p !== null))]
      if (contact.name?.[0]) onName?.(contact.name[0])
      if (found.length > 1) setChoices(found)
      else if (found[0]) put(showPhone(found[0]))
      else setTrouble('That contact has no 10-digit mobile number.')
    } catch {
      setTrouble('Your contacts did not open. Type the number instead.')
    }
  }
  const problem = trouble || wrong
  return (
    <div className="field">
      <label htmlFor={id}>{optional ? 'Phone number (optional)' : 'Phone number'}</label>
      <input
        id={id} name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={17} placeholder="10-digit mobile number"
        value={value} disabled={disabled} onChange={(e) => put(e.target.value)}
        aria-invalid={Boolean(problem)} aria-describedby={`${id}-wrong`}
      />
      <p id={`${id}-wrong`} className="wrong" role="alert">
        {problem}
      </p>
      {choices.length > 0 && (
        <div className="numbers" role="group" aria-label="This contact has more than one number">
          {choices.map((phone) => (
            <button key={phone} type="button" className="btn btn-soft small num" onClick={() => put(showPhone(phone))}>
              {showPhone(phone)}
            </button>
          ))}
        </div>
      )}
      {book && !disabled && (
        <button type="button" className="btn btn-soft small" onClick={() => void pickFrom(book)}>
          <AddressBookIcon size={18} /> Pick from contacts
        </button>
      )}
    </div>
  )
}
