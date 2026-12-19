/** Shows how long each step takes, only when the address has ?debug=1. */
import { useSyncExternalStore } from 'react'

export const TIMING = /[?&]debug=1\b/.test(window.location.href)

let started = 0
let lines: string[] = []
const watchers = new Set<() => void>()

/** Starts counting from now. */
export function timeFrom(step: string) {
  if (!TIMING) return
  started = performance.now()
  lines = [step]
  watchers.forEach((tell) => tell())
}

export function mark(step: string) {
  if (!TIMING || !started) return
  const line = `${((performance.now() - started) / 1000).toFixed(2)} s  ${step}`
  lines = [...lines, line]
  console.info(`[timing] ${lines[0]}: ${line}`)
  watchers.forEach((tell) => tell())
}

export const useTiming = () =>
  useSyncExternalStore((tell) => {
    watchers.add(tell)
    return () => watchers.delete(tell)
  }, () => lines)
