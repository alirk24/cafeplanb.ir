import { useEffect } from 'react'

const ORDER_REFRESH_MS = 8_000

/** Refresh after returning to the page and while there are orders in the kitchen. */
export function useOrderRefresh(refresh: () => void, active: boolean, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const whenVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', whenVisible)
    const timer = active ? window.setInterval(whenVisible, ORDER_REFRESH_MS) : undefined
    return () => {
      document.removeEventListener('visibilitychange', whenVisible)
      window.clearInterval(timer)
    }
  }, [refresh, active, enabled])
}
