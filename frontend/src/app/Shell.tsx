import { BellSimpleIcon, BookOpenTextIcon, CalendarBlankIcon, CheckCircleIcon, MicrophoneIcon } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigation, useOutlet } from 'react-router'
import { useAccount } from '../account/session'
import { ease, spring } from '../lib/motion'
import { useWide } from '../lib/wide'
import { ShopProvider } from '../lib/shop'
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

const slide = {
  enter: (d: number) => ({ opacity: 0, x: d * 28 }),
  here: { opacity: 1, x: 0, transition: { duration: 0.22, ease } },
  leave: (d: number) => ({ opacity: 0, x: d * -20, transition: { duration: 0.1 } }),
}

function Page({ dir, children }: { dir: number; children: ReactNode }) {
  // Braces matter: in new Chrome versions scrollTo returns a promise, which is not a valid cleanup.
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  return (
    <motion.div className="page" custom={dir} variants={slide} initial="enter" animate="here" exit="leave">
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
      <Link to="/" className="side-logo on-red">
        <img src="favicon.svg" width="36" height="36" alt="" />
        Khata Munshi
      </Link>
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
          <main id="main" tabIndex={-1}>
            <AnimatePresence mode="wait" initial={false} custom={route.dir}>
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
