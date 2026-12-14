import { AUTH_CHANGED_EVENT } from './api'

/**
 * What the chat list and each chat last showed, kept for the visit so going back to one draws it at once; the
 * screen then reads the server again behind it and the snapshot follows. Unlike the answers api.ts keeps, a
 * live event does not drop these (a screen always re-reads anyway). They stay in memory only, never on the
 * device's storage, and go when someone signs in or out.
 */
const shown = new Map<string, unknown>()

/** At most this many screens are remembered; the one looked at longest ago goes first. */
const MAX_REMEMBERED = 30

export function rememberShown(key: string, value: unknown) {
  shown.delete(key)
  shown.set(key, value)
  if (shown.size > MAX_REMEMBERED) {
    const oldest = shown.keys().next().value
    if (oldest !== undefined) shown.delete(oldest)
  }
}

export function forgetShown(key: string) {
  shown.delete(key)
}

export function recallShown<T>(key: string): T | undefined {
  return shown.get(key) as T | undefined
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_CHANGED_EVENT, () => shown.clear())
}
