import { useSyncExternalStore } from 'react'

/** Same width as the laptop layout in app.css. */
const query = matchMedia('(min-width: 1000px)')
const watch = (tell: () => void) => {
  query.addEventListener('change', tell)
  return () => query.removeEventListener('change', tell)
}

/** True when there is room for the laptop layout: side menu, and the ledger beside an account. */
export const useWide = () => useSyncExternalStore(watch, () => query.matches)
