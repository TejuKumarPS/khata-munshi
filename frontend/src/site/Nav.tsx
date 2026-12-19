import { ListIcon, XIcon } from '@phosphor-icons/react'
import { useMotionValueEvent, useScroll } from 'motion/react'
import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { START } from './start'

const LINKS = [
  { to: '/?s=product', label: 'Product' },
  { to: '/?s=how', label: 'How it works' },
  { to: '/about', label: 'About' },
  { to: '/?s=faq', label: 'FAQ' },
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
  const { pathname } = useLocation()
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
              menu.current?.showModal()
              onMenu(true)
            }}
          >
            <ListIcon size={24} />
          </button>
        </nav>
      </header>
      <dialog ref={menu} className="menu-sheet glass sheet-glass" aria-label="Menu" onClose={() => onMenu(false)}>
        <div>
          <Logo />
          <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => menu.current?.close()}>
            <XIcon size={24} />
          </button>
        </div>
        <ul>
          {LINKS.map((l) => (
            <li key={l.label}>
              <Link to={l.to} onClick={() => menu.current?.close()}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        <Link to={START} className="btn btn-main wide">
          Open app
        </Link>
      </dialog>
    </>
  )
}
