import { useCallback, useEffect, useState } from 'react'
import { fetchSocialThreads } from './api'
import { usePresenceLookup, useThreadEvents } from './realtime'

type Counts = { unread: number; dozTurns: number }
const NONE: Counts = { unread: 0, dozTurns: 0 }

// The last counts read, so a page that mounts shows them at once instead of flashing from zero.
let cached: Counts = NONE

/**
 * What is waiting for the signed-in member in their chats: unread messages (invite cards included) and Doz games
 * where it is their turn. Read when `enabled` turns true and when `refreshKey` changes, then kept live: a message
 * or a move anywhere, and anyone coming online or going offline (a game with an offline player does not count).
 */
export function useSocialNotifications(enabled: boolean, refreshKey = ''): Counts {
  const [counts, setCounts] = useState(cached)
  const presenceVersion = usePresenceLookup().version

  const refresh = useCallback(() => {
    fetchSocialThreads()
      .then((data) => {
        cached = { unread: data.unreadTotal || 0, dozTurns: data.dozTurnTotal || 0 }
        setCounts(cached)
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (enabled) refresh()
  }, [enabled, refresh, refreshKey, presenceVersion])

  useThreadEvents(() => {
    if (enabled) refresh()
  })

  return enabled ? counts : NONE
}
