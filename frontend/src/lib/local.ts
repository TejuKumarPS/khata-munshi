import { useSyncExternalStore } from 'react'

/**
 * Small notes kept on this phone: who was reminded, and who is snoozed. The API has no field for
 * either, so they do not follow the shopkeeper to another device.
 */
interface Notes {
  reminded: Record<string, number>
  snoozed: Record<string, number>
}
const KEY = 'khata-reminders'
const EMPTY: Notes = { reminded: {}, snoozed: {} }
const listeners = new Set<() => void>()

function read(): Notes {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Notes>) }
  } catch {
    return EMPTY
  }
}
let notes = read()

function write(next: Notes) {
  notes = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Private browsing: the notes last until the page closes.
  }
  listeners.forEach((l) => l())
}

export const SNOOZE_DAYS = 3
export const markReminded = (id: string) => write({ ...notes, reminded: { ...notes.reminded, [id]: Date.now() } })
export const snooze = (id: string) =>
  write({ ...notes, snoozed: { ...notes.snoozed, [id]: Date.now() + SNOOZE_DAYS * 86_400_000 } })
export const wake = (id: string) => write({ ...notes, snoozed: { ...notes.snoozed, [id]: 0 } })
export const clearNotes = () => write(EMPTY)

export const useNotes = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => notes,
  )
