import { CheckIcon, CopyIcon, WhatsappLogoIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { useAccount } from '../account/session'
import { markReminded } from '../lib/local'
import { showPhone } from '../lib/phone'
import { reminder, whatsapp } from '../lib/sentences'
import { useShop } from '../lib/shop'
import { Sheet } from '../ui/Sheet'
import { useShell } from './ShellContext'

export interface Owing {
  customer_id: string
  name: string
  balance: number
}

function Message({ to, onClose }: { to: Owing; onClose: () => void }) {
  const { shopName } = useAccount()
  const { toast } = useShell()
  const phone = useShop().findCustomer(to.customer_id)?.phone
  const [copied, setCopied] = useState(false)
  const text = reminder(to.name, to.balance, shopName)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      toast({ text: 'Could not copy', detail: 'Press and hold the message to copy it.' })
    }
  }
  return (
    <>
      <div className="chat">
        <p>{text}</p>
      </div>
      <p className="soft">
        {phone
          ? `WhatsApp opens your chat with ${showPhone(phone)}. You press send.`
          : 'WhatsApp opens with this message. You choose who gets it.'}
      </p>
      <div className="pair">
        <button type="button" className="btn btn-plain" onClick={() => void copy()}>
          {copied ? <CheckIcon size={20} /> : <CopyIcon size={20} />} <span role="status">{copied ? 'Copied' : 'Copy'}</span>
        </button>
        <a
          className="btn btn-got" href={whatsapp(text, phone)} target="_blank" rel="noreferrer"
          onClick={() => {
            markReminded(to.customer_id)
            onClose()
          }}
        >
          <WhatsappLogoIcon size={20} weight="fill" /> WhatsApp
        </a>
      </div>
    </>
  )
}

/** Shows the exact message before it leaves the app. */
export function ReminderSheet({ to, onClose }: { to: Owing | null; onClose: () => void }) {
  return (
    <Sheet open={to !== null} title={to ? `Remind ${to.name}` : 'Reminder'} onClose={onClose}>
      {to && <Message to={to} onClose={onClose} />}
    </Sheet>
  )
}
