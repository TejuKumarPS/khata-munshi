import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, type ApiErrorKind } from '../api'
import type { Ledger, LedgerCustomer } from './types'

export interface Resource<T> {
  data: T | undefined
  error: ApiErrorKind | undefined
  loading: boolean
  reload: (how?: () => Promise<T>) => Promise<void>
}

export const errorKind = (cause: unknown): ApiErrorKind =>
  cause instanceof ApiError ? cause.kind : 'server'

/** Loads on mount and whenever `load` changes. Keeps the old data on screen while reloading. */
export function useResource<T>(load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ data?: T; error?: ApiErrorKind; loading: boolean }>({ loading: true })
  const latest = useRef(0)

  const reload = useCallback(
    async (how: () => Promise<T> = load) => {
      const id = ++latest.current
      setState((s) => ({ ...s, loading: true, error: undefined }))
      try {
        const data = await how()
        if (id === latest.current) setState({ data, loading: false })
      } catch (cause) {
        if (id === latest.current) setState((s) => ({ ...s, loading: false, error: errorKind(cause) }))
      }
    },
    [load],
  )

  useEffect(() => {
    void reload()
    return () => {
      latest.current += 1
    }
  }, [reload])

  return { data: state.data, error: state.error, loading: state.loading, reload }
}

export interface SavedMark {
  customerId: string
  entryId: string
}

interface ShopValue {
  ledger: Resource<Ledger>
  /** Goes up by one after every save or reset, so screens know their data is old. */
  version: number
  lastSaved: SavedMark | undefined
  noteSaved: (mark: SavedMark) => void
  resetShop: () => Promise<void>
  findCustomer: (id: string) => LedgerCustomer | undefined
}

const ShopContext = createContext<ShopValue | null>(null)

export function ShopProvider({ children }: { children: ReactNode }) {
  const ledger = useResource(api.getLedger)
  const [version, setVersion] = useState(0)
  const [lastSaved, setLastSaved] = useState<SavedMark>()
  const { reload, data } = ledger

  const noteSaved = useCallback(
    (mark: SavedMark) => {
      setLastSaved(mark)
      setVersion((v) => v + 1)
      void reload()
    },
    [reload],
  )

  const resetShop = useCallback(async () => {
    await api.resetDemo()
    setLastSaved(undefined)
    setVersion((v) => v + 1)
    await reload()
  }, [reload])

  const findCustomer = useCallback(
    (id: string) => data?.customers.find((c) => c.customer_id === id),
    [data],
  )

  const value = useMemo(
    () => ({ ledger, version, lastSaved, noteSaved, resetShop, findCustomer }),
    [ledger, version, lastSaved, noteSaved, resetShop, findCustomer],
  )
  return <ShopContext value={value}>{children}</ShopContext>
}

export function useShop(): ShopValue {
  const value = use(ShopContext)
  if (!value) throw new Error('useShop needs ShopProvider')
  return value
}

const builtFor = new Map<unknown, number>()

/**
 * Reminders and the summary are read from tables that a daily job writes. If entries have changed
 * since they were last built, ask for a rebuild instead of showing yesterday's figures.
 */
export function useBuilt<T>(get: () => Promise<T>, rebuild: () => Promise<T>): Resource<T> {
  const { version } = useShop()
  const load = useCallback(async () => {
    const data = await (version === (builtFor.get(get) ?? 0) ? get() : rebuild())
    builtFor.set(get, version)
    return data
  }, [version, get, rebuild])
  return useResource(load)
}
