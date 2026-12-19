import { Link } from 'react-router'
import { Logo } from '../ui/Logo'

export function Footer() {
  return (
    <footer className="foot on-red">
      <div>
        <Logo />
        <p>The voice ledger for kirana shops.</p>
      </div>
      <ul>
        <li><Link to="/about">About</Link></li>
        <li><Link to="/privacy">Privacy</Link></li>
        <li><Link to="/terms">Terms</Link></li>
        <li><Link to="/about?s=contact">Contact</Link></li>
      </ul>
      <p>Made in India</p>
    </footer>
  )
}
