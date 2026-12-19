import { Link } from 'react-router'

/**
 * The logo, linking home. Phones show the symbol alone. Wider screens add the name:
 * the two-colour wordmark on light backgrounds, white text on red ones.
 */
export function Logo({ on = 'red', className = '' }: { on?: 'red' | 'light'; className?: string }) {
  return (
    <Link to="/" className={`logo ${className}`} aria-label="Khata Munshi, home">
      {on === 'light' && <img className="logo-full" src="brand/logo-wordmark.svg" width="129" height="28" alt="" />}
      <img
        className="logo-mark" src={on === 'red' ? 'brand/logo-symbol-white.svg' : 'brand/logo-symbol.svg'}
        width="32" height="23" alt=""
      />
      {on === 'red' && <span>Khata Munshi</span>}
    </Link>
  )
}
