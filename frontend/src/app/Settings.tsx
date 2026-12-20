import { ArrowCounterClockwiseIcon, CaretRightIcon, HouseIcon, SignOutIcon, SnowflakeIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ACCOUNTS_ON, signOut, useAccount } from '../account/session'
import { clearNotes } from '../lib/local'
import { useShop } from '../lib/shop'
import { setSnow, useSnow } from '../lib/snow'
import { Avatar } from '../ui/parts'
import { Sheet } from '../ui/Sheet'
import { useShell } from './ShellContext'

export function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { resetShop } = useShop()
  const { toast } = useShell()
  const { email, shopName } = useAccount()
  const snow = useSnow()
  const [step, setStep] = useState<'menu' | 'sure' | 'busy' | 'failed'>('menu')

  const close = () => {
    onClose()
    setStep('menu')
  }
  const reset = async () => {
    setStep('busy')
    try {
      await resetShop()
      clearNotes()
      close()
      toast({ text: 'Sample shop reset', detail: 'The 12 sample customers are back.' })
    } catch {
      setStep('failed')
    }
  }

  return (
    <Sheet open={open} title="Settings" onClose={close}>
      {step === 'menu' ? (
        <>
          <div className="entry-card">
            <Avatar name={shopName} size={44} />
            <p>
              <strong>{shopName}</strong>
              <span>{email ? `Logged in as ${email}` : 'Sample shop'}</span>
            </p>
          </div>
          <ul className="menu">
            <li>
              <button type="button" role="switch" aria-checked={snow} onClick={() => setSnow(!snow)}>
                <SnowflakeIcon size={20} /> Snow effect <i className="switch" aria-hidden="true" />
              </button>
            </li>
            <li>
              <button type="button" onClick={() => setStep('sure')}>
                <ArrowCounterClockwiseIcon size={20} /> Reset sample shop <CaretRightIcon size={16} />
              </button>
            </li>
            <li>
              <Link to="/">
                <HouseIcon size={20} /> Khata Munshi home <CaretRightIcon size={16} />
              </Link>
            </li>
            {email && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    // The next person to log in here may have a different shop.
                    if (ACCOUNTS_ON) clearNotes()
                    signOut()
                  }}
                >
                  <SignOutIcon size={20} /> Log out <CaretRightIcon size={16} />
                </button>
              </li>
            )}
          </ul>
        </>
      ) : (
        <>
          <p className="soft" role={step === 'failed' ? 'alert' : undefined}>
            {step === 'failed'
              ? 'The shop could not be reset. Try again.'
              : 'This clears every entry you added and brings back the 12 sample customers. It cannot be undone.'}
          </p>
          <div className="pair">
            <button type="button" className="btn btn-plain" onClick={() => setStep('menu')}>
              Keep it
            </button>
            <button type="button" className="btn btn-main" disabled={step === 'busy'} onClick={() => void reset()}>
              {step === 'busy' ? 'Resetting…' : 'Reset shop'}
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}
