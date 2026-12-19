import { XIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'motion/react'
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { glide } from '../lib/motion'
import { useWide } from '../lib/wide'

interface Props {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  /** Keeps the heading for screen readers only, when the content has its own. */
  quietTitle?: boolean
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled)'

function Panel({ title, onClose, children, quietTitle }: Omit<Props, 'open'>) {
  const box = useRef<HTMLDivElement>(null)
  const drag = useDragControls()
  const still = useReducedMotion()
  const wide = useWide()
  // Up from the edge on a phone; in the middle of the screen on a laptop.
  const away = still ? { opacity: 0 } : wide ? { opacity: 0, y: 24, scale: 0.97 } : { y: '112%' }

  useEffect(() => {
    const before = document.activeElement
    const root = document.documentElement
    root.classList.add('sheet-open')
    box.current?.focus({ preventScroll: true })
    return () => {
      root.classList.remove('sheet-open')
      if (before instanceof HTMLElement) before.focus({ preventScroll: true })
    }
  }, [])

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
    if (e.key !== 'Tab' || !box.current) return
    const all = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const first = all[0]
    const last = all.at(-1)
    const at = document.activeElement
    if (e.shiftKey && (at === first || at === box.current)) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && at === last) {
      e.preventDefault()
      first?.focus()
    }
  }
  const dropped = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 600) onClose()
  }

  return (
    <div className="sheet-layer">
      <motion.div
        className="scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
      />
      <motion.div
        ref={box}
        className="sheet glass sheet-glass"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={keys}
        initial={away}
        animate={still ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        exit={{ ...away, transition: { duration: wide ? 0.16 : 0.24, ease: [0.4, 0, 1, 1] } }}
        transition={glide}
        drag={still || wide ? false : 'y'}
        dragControls={drag}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.04, bottom: 0.7 }}
        onDragEnd={dropped}
      >
        <div className="sheet-grip" onPointerDown={(e) => drag.start(e)}>
          <span />
        </div>
        <header className={quietTitle ? 'sheet-head quiet' : 'sheet-head'}>
          <h2 className={quietTitle ? 'sr-only' : undefined}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <XIcon size={20} />
          </button>
        </header>
        {children}
      </motion.div>
    </div>
  )
}

/** A bottom sheet. Swipe the handle down, tap outside, or press Escape to close it. */
export function Sheet({ open, ...rest }: Props) {
  return createPortal(<AnimatePresence>{open && <Panel key="sheet" {...rest} />}</AnimatePresence>, document.body)
}
