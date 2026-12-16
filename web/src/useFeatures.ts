import { useSyncExternalStore } from 'react'
import { fetchFeatures, type Features } from './api'

const STORE_KEY = 'planb-features'
const OFF: Features = { skillsProjects: false, christmasTheme: false }

function lastSeen(): Features {
  try {
    // Restore member controls, but wait for the server before showing seasonal decorations.
    return { ...OFF, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}'), christmasTheme: false }
  } catch {
    return OFF
  }
}

let current = lastSeen()
const listeners = new Set<() => void>()
let timer: number
let loading = false

async function refresh() {
  if (loading || document.hidden) return
  loading = true
  // Keep the last successful settings while offline.
  const next = await fetchFeatures().catch(() => null)
  loading = false
  if (!next || !listeners.size) return
  if (
    next.skillsProjects === current.skillsProjects &&
    next.smsLogin === current.smsLogin &&
    next.christmasTheme === current.christmasTheme
  ) return

  current = next
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(current))
  } catch {
    // Private mode: read again next time.
  }
  listeners.forEach((notify) => notify())
}

// The menu and decorations share one request and one timer, even on a page with several subscribers.
function subscribe(notify: () => void) {
  listeners.add(notify)
  if (listeners.size === 1) {
    void refresh()
    timer = window.setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
  }
  return () => {
    listeners.delete(notify)
    if (!listeners.size) {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      current = { ...current, christmasTheme: false }
    }
  }
}

export function useFeatures(): Features {
  return useSyncExternalStore(subscribe, () => current)
}
