import type { ReactNode } from 'react'
import { Link } from 'react-router'
import '../styles/account.css'

/** The page around every login step: red, with one white card. */
export function Frame({ title, text, children }: { title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <main className="door on-red lines">
      <Link to="/" className="door-logo">
        <img src="favicon.svg" width="36" height="36" alt="" /> Khata Munshi
      </Link>
      <div className="door-card">
        <h1>{title}</h1>
        {text && <p className="soft">{text}</p>}
        {children}
      </div>
    </main>
  )
}
