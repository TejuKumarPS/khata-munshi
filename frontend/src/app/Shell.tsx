import { BellSimpleIcon, BookOpenTextIcon, CalendarBlankIcon, CheckCircleIcon, MicrophoneIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigation, useOutlet } from 'react-router'
import { useAccount } from '../account/session'
import { ease, spring } from '../lib/motion'
import { useWide } from '../lib/wide'
import { ShopProvider } from '../lib/shop'
import { Logo } from '../ui/Logo'
import { Snow } from '../ui/Snow'
import { ShellContext, type Toast } from './ShellContext'
import '../styles/app.css'

const TABS = [
  { to: '/app/speak', label: 'Speak', Icon: MicrophoneIcon },
  { to: '/app/ledger', label: 'Ledger', Icon: BookOpenTextIcon },
  { to: '/app/reminders', label: 'Reminders', Icon: BellSimpleIcon },
  { to: '/app/today', label: 'Today', Icon: CalendarBlankIcon },
] as const

/** How far along the bar a screen sits. A customer page counts as half a step past the ledger. */
const place = (path: string) => {
  const i = TABS.findIndex((t) => path.startsWith(t.to))
  return i === 1 && path !== '/app/ledger' ? 1.5 : i
}

/**
 * The new page fades in over the old one, which stays in place until it is covered.
 * Opacity only: a transform here would drag the page's fixed buttons along with it.
 */
const swap = {
  enter: { opacity: 0 },
  here: { opacity: 1, transition: { duration: 0.24, ease } },
  // On a laptop the pages are see-through, so the old one has to fade at the same time.
  leave: (wide: boolean) => ({ opacity: 0, transition: wide ? { duration: 0.14 } : { duration: 0.1, delay: 0.4 } }),
}

const PINNED = ['position', 'top', 'left', 'width', 'minHeight', 'margin', 'pointerEvents'] as const

/** Freezes a leaving page exactly where it is, so scrolling the new page to the top does not move it. */
function pin(page: HTMLElement) {
  if (page.style.position === 'fixed') return
  const { top, left, width } = page.getBoundingClientRect()
  Object.assign(page.style, {
    position: 'fixed', top: `${top}px`, left: `${left}px`, width: `${width}px`,
    minHeight: `calc(100dvh + ${-top}px)`, margin: '0', pointerEvents: 'none',
  })
}

function Page({ dir, children }: { dir: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const present = useIsPresent()
  useLayoutEffect(() => {
    const me = box.current
    if (!me || !present) return
    // Going straight back to a page that was still leaving brings the same one back.
    for (const name of PINNED) me.style[name] = ''
    for (const page of me.parentElement?.children ?? []) if (page !== me && page instanceof HTMLElement) pin(page)
    window.scrollTo(0, 0)
  }, [present])
  return (
    <motion.div
      ref={box} className="page" variants={swap} initial="enter" animate="here" exit="leave"
      inert={!present} style={{ '--from': `${dir * 22}px` } as CSSProperties}
    >
      {children}
    </motion.div>
  )
}

function Tabs({ path: here, hidden }: { path: string; hidden: boolean }) {
  // Follows the tap at once, even if the next screen is still loading.
  const path = useNavigation().location?.pathname ?? here
  const onRed = useWide() || path.startsWith('/app/speak')
  const at = Math.max(0, TABS.findIndex((t) => path.startsWith(t.to)))
  return (
    <motion.nav
      aria-label="Main"
      className="tabs-dock"
      inert={hidden}
      initial={false}
      animate={hidden ? { opacity: 0, y: 20, scale: 0.96 } : { opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.25, ease }}
    >
      <Logo className="side-logo on-red" />
      <ul className={`tabs glass ${onRed ? 'on-red' : 'light'}`} style={{ '--at': at } as CSSProperties}>
        {/* Moved by CSS, so it stays smooth while the next screen is being drawn. */}
        <li className="tab-pill" aria-hidden="true" />
        {TABS.map(({ to, label, Icon }) => {
          const active = path.startsWith(to)
          return (
            <li key={to} className={to === '/app/speak' ? 'tab-speak' : undefined}>
              <Link to={to} aria-current={active ? 'page' : undefined}>
                <span className="tab-icon">
                  <Icon size={22} weight={active || to === '/app/speak' ? 'fill' : 'regular'} />
                </span>
                <span className="tab-label">{label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </motion.nav>
  )
}

function Toasts({ toasts, drop }: { toasts: Toast[]; drop: (id: number) => void }) {
  return (
    <div className="toasts" role="status">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout="position"
            className="toast glass sheet-glass"
            initial={{ opacity: 0, y: -24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.96 }}
            transition={spring}
          >
            <CheckCircleIcon size={22} weight="fill" className="got" />
            <p>
              <strong>{t.text}</strong>
              {t.detail && <span>{t.detail}</span>}
            </p>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action?.run()
                  drop(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function Shell() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  const wide = useWide()
  const { email } = useAccount()
  const [toasts, setToasts] = useState<Toast[]>([])
  const [quiet, setQuiet] = useState(false)
  const next = useRef(0)

  const at = place(pathname)
  const [route, setRoute] = useState({ at, dir: 0 })
  if (route.at !== at) setRoute({ at, dir: at > route.at ? 1 : -1 })

  const drop = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const toast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = ++next.current
      setToasts((all) => [...all.slice(-1), { ...t, id }])
      setTimeout(() => drop(id), t.action ? 6000 : 3000)
    },
    [drop],
  )
  const value = useMemo(() => ({ toast, setQuiet }), [toast])

  // Fetch the other tabs early, so the first visit to each one opens without a wait.
  useEffect(() => {
    const timer = setTimeout(() => {
      void Promise.allSettled([import('./Speak'), import('./LedgerLayout'), import('./Customer'), import('./Reminders'), import('./Today')])
    }, 600)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    const name = TABS.find((t) => pathname.startsWith(t.to))?.label
    document.title = name ? `${name} | Khata Munshi` : 'Khata Munshi'
  }, [pathname])

  // Logged out here, or the server ended the session.
  if (email === null) return <Navigate to="/login" replace />
  return (
    <ShopProvider>
      <ShellContext value={value}>
        <a
          className="skip"
          href="#main"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('main')?.focus()
          }}
        >
          Skip to content
        </a>
        <div className="app">
          {wide && !pathname.startsWith('/app/speak') && <Snow faint />}
          <main id="main" tabIndex={-1}>
            <AnimatePresence initial={false} custom={wide}>
              <Page key={wide && pathname.startsWith('/app/ledger') ? 'ledger' : pathname} dir={route.dir}>
                {outlet}
              </Page>
            </AnimatePresence>
          </main>
          <Tabs path={pathname} hidden={quiet} />
          <Toasts toasts={toasts} drop={drop} />
        </div>
      </ShellContext>
    </ShopProvider>
  )
}
