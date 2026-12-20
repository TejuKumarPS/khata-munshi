import { useSyncExternalStore } from 'react'

/** The "Snow effect" switch in Settings, kept on this device. On until someone turns it off. */
const KEY = 'khata-snow'
const listeners = new Set<() => void>()

let on = true
try {
  on = localStorage.getItem(KEY) !== 'off'
} catch {
  // Storage is blocked: it stays on.
}

export function setSnow(next: boolean) {
  on = next
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off')
  } catch {
    // Private browsing: the choice lasts until the page closes.
  }
  listeners.forEach((l) => l())
}

export const useSnow = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => on,
  )
