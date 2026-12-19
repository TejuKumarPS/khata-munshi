import { CaretRightIcon, ListIcon, MicrophoneIcon, QuestionIcon, StorefrontIcon, UsersThreeIcon, XIcon } from '@phosphor-icons/react'
import { motion, useMotionValueEvent, useScroll } from 'motion/react'
import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { spring } from '../lib/motion'
import { Picture } from '../ui/Picture'
import { START } from './start'

const LINKS = [
  { to: '/?s=product', label: 'Product', Icon: StorefrontIcon },
  { to: '/?s=how', label: 'How it works', Icon: MicrophoneIcon },
  { to: '/about', label: 'About', Icon: UsersThreeIcon },
  { to: '/?s=faq', label: 'FAQ', Icon: QuestionIcon },
]

export function Logo() {
  return (
    <Link to="/" className="logo">
      <img src="favicon.svg" width="32" height="32" alt="" />
      Khata Munshi
    </Link>
  )
}

export function Nav({ onMenu }: { onMenu: (open: boolean) => void }) {
  const { scrollY } = useScroll()
  const { pathname, search } = useLocation()
  /** The menu item under the finger or cursor. The highlight slides to it. */
  const [near, setNear] = useState<string | null>(null)
  const [state, setState] = useState({ hidden: false, top: true })
  const menu = useRef<HTMLDialogElement>(null)

  useMotionValueEvent(scrollY, 'change', (y) => {
    const before = scrollY.getPrevious() ?? 0
    const top = y < 24
    setState((s) => {
      const hidden = top ? false : y > before + 2 ? true : y < before - 2 ? false : s.hidden
      return s.hidden === hidden && s.top === top ? s : { hidden, top }
    })
  })

  const here = LINKS.find((l) => l.to === pathname + search)?.to
  const onRed = (pathname === '/' || pathname === '/about') && state.top
  return (
    <>
      <header className={`nav-dock${state.hidden ? ' hidden' : ''}${state.top ? '' : ' small'}`}>
        <nav aria-label="Site" className={`nav glass ${onRed ? 'on-red' : 'light'}`}>
          <Logo />
          <ul>
            {LINKS.map((l) => (
              <li key={l.label}>
                <Link to={l.to}>{l.label}</Link>
              </li>
            ))}
          </ul>
          <Link to={START} className={`btn small ${onRed ? 'btn-white' : 'btn-main'}`}>
            Open app
          </Link>
          <button
            type="button" className="icon-btn" aria-label="Open menu"
            onClick={() => {
              setNear(null)
              menu.current?.showModal()
              onMenu(true)
            }}
          >
            <ListIcon size={24} />
          </button>
        </nav>
      </header>
      <dialog
        ref={menu} className="menu-sheet on-red" aria-label="Menu" onClose={() => onMenu(false)}
        onClick={(e) => {
          if (e.target === menu.current) menu.current.close()
        }}
      >
        <div className="menu-glass">
          <div className="menu-top">
            <Logo />
            <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => menu.current?.close()}>
              <XIcon size={22} />
            </button>
          </div>
          <ul onPointerLeave={() => setNear(null)}>
            {LINKS.map(({ to, label, Icon }) => (
              <li key={label}>
                <Link
                  to={to} aria-current={here === to ? 'page' : undefined}
                  onPointerEnter={() => setNear(to)} onPointerDown={() => setNear(to)} onFocus={() => setNear(to)}
                  onClick={() => menu.current?.close()}
                >
                  {(near ?? here) === to && <motion.span className="menu-pill" layoutId="menu-pill" transition={spring} />}
                  <span className="menu-icon">
                    <Icon size={22} weight="bold" />
                  </span>
                  <b>{label}</b>
                  <CaretRightIcon size={18} />
                </Link>
              </li>
            ))}
          </ul>
          <div className="menu-end">
            <Picture name="sharma-chai" alt="" width={702} height={1200} sizes="130px" />
            <Link to={START} className="btn btn-white">
              Open app
            </Link>
          </div>
        </div>
      </dialog>
    </>
  )
}
