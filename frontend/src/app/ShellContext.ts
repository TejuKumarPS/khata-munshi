import { createContext, use } from 'react'

export interface Toast {
  id: number
  text: string
  detail?: string
  action?: { label: string; run: () => void }
}

interface ShellValue {
  toast: (toast: Omit<Toast, 'id'>) => void
  /** Hides the bottom bar while the shopkeeper is talking. */
  setQuiet: (quiet: boolean) => void
}

export const ShellContext = createContext<ShellValue | null>(null)

export function useShell(): ShellValue {
  const value = use(ShellContext)
  if (!value) throw new Error('useShell needs Shell')
  return value
}
