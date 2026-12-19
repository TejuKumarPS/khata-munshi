import '@fontsource/instrument-serif/latin-400-italic.css'
import '@fontsource/yatra-one/latin-400.css'
import '../styles/site.css'
import Lenis from 'lenis'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Footer } from './Footer'
import { Nav } from './Nav'

/** The frame around every public page: nav, footer, smooth scrolling and links to a section (?s=faq). */
export function Site() {
  const { pathname, search, key } = useLocation()
  const still = useReducedMotion()
  const lenis = useRef<Lenis>(null)

  useEffect(() => {
    if (still) return
    const l = new Lenis({ autoRaf: true, lerp: 0.12 })
    lenis.current = l
    return () => {
      l.destroy()
      lenis.current = null
    }
  }, [still])

  useEffect(() => {
    document.title = pathname === '/' ? 'Khata Munshi: the AI assistant that keeps your khata' : `${pathname.slice(1, 2).toUpperCase()}${pathname.slice(2)} | Khata Munshi`
    // One frame later, so the page has its full height.
    const frame = requestAnimationFrame(() => {
      const id = new URLSearchParams(search).get('s')
      const el = id && document.getElementById(id)
      const l = lenis.current
      if (el) {
        if (l) l.scrollTo(el, { offset: -96 })
        else el.scrollIntoView()
      } else if (l) l.scrollTo(0, { immediate: true, force: true })
      else window.scrollTo(0, 0)
    })
    return () => cancelAnimationFrame(frame)
  }, [pathname, search, key])

  return (
    <div className="site">
      <a
        className="skip"
        href="#page"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('page')?.focus()
        }}
      >
        Skip to content
      </a>
      <Nav onMenu={(open) => (open ? lenis.current?.stop() : lenis.current?.start())} />
      <main id="page" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
