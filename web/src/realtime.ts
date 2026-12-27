import { useEffect, useRef, useSyncExternalStore } from 'react'
import { ADMIN_AUTH_EVENT, AUTH_CHANGED_EVENT, CHAT_ANSWERS, forgetAnswers, getAdminToken, getUserToken } from './api'
import type { BattleFrame, Department, SiegeFrame, SocialMessage, SumoFrame } from './types'

/** A conversation with `peerId` changed; `message` is the one added or changed, when there was exactly one. */
export type ThreadEvent = {
  type: 'thread'
  peerId: string
  message: SocialMessage | null
  /** A message that was deleted, when that is what changed. */
  deletedId?: string
}
type Listener = (event: ThreadEvent) => void
type PresenceEvent = { type: 'presence'; userId: string; online: boolean; lastSeenAt?: string }

/** A new online order, sent to signed-in staff who may view orders. */
export type NewOrderEvent = {
  type: 'order-new'
  order: {
    id: string
    seat: number | null
    total: number
    departments?: Department[]
    customerName: string | null
    createdAt: string
  }
}
type OrderListener = (event: NewOrderEvent) => void

/** What someone is doing in a chat with me right now: writing a message, or recording a voice message. */
export type PeerActivity = 'typing' | 'recording'

/** "Is typing" is shown for this long after the last sign of it, and sent at most this often while typing. */
const TYPING_SHOWN_MS = 4_000
const TYPING_SEND_GAP_MS = 2_000
const RECONNECT_MIN_MS = 1_000
const RECONNECT_MAX_MS = 10_000

// One socket for the whole app: every page that listens shares it, and it closes when nobody does.
// A second, staff-only socket: the member socket follows a member token, the panel follows a staff token.
let staffSocket: WebSocket | null = null
let staffToken = ''
let staffRetryMs = RECONNECT_MIN_MS
let staffRetryTimer: number | undefined
const staffOrderListeners = new Set<OrderListener>()
let socket: WebSocket | null = null
let socketToken = ''
let connected = false
// Whether the socket has been up before in this visit, to tell a reconnect from the first connect.
let everConnected = false
let retryMs = RECONNECT_MIN_MS
let retryTimer: number | undefined
const listeners = new Set<Listener>()
const statusListeners = new Set<() => void>()
// The live sumo match's frames (product owner, 2026-11-25), for whichever board is open.
const sumoListeners = new Set<(frame: SumoFrame) => void>()
// The live tower battle's frames, the same way.
const battleListeners = new Set<(frame: BattleFrame) => void>()
// The live slingshot battle's frames, the same way (2026-11-29).
const siegeListeners = new Set<(frame: SiegeFrame) => void>()

// Presence. The server sends everyone who is online when the socket signs in, then one event per change.
// `presenceKnown` is false while the socket is down: nobody is shown offline on a guess.
let keepAlive = false
let presenceKnown = false
let onlineIds = new Set<string>()
const lastSeen = new Map<string, string>()
let presenceVersion = 0
const presenceListeners = new Set<() => void>()

// Who is typing or recording to me right now: userId -> what, and the timer that ends it. Never stored, only
// passed on by the server.
const typingTimers = new Map<string, { activity: PeerActivity; timer: number }>()
let typingVersion = 0
const typingListeners = new Set<() => void>()
let lastTypingSent = { at: 0, activity: 'typing' as PeerActivity }

function setTyping(userId: string, activity: PeerActivity | null) {
  const current = typingTimers.get(userId)
  window.clearTimeout(current?.timer)
  if (activity) {
    typingTimers.set(userId, {
      activity,
      timer: window.setTimeout(() => setTyping(userId, null), TYPING_SHOWN_MS),
    })
    // Only a change is told to the page; the same activity again just lasts longer.
    if (current?.activity === activity) return
  } else if (!typingTimers.delete(userId)) {
    return
  }
  typingVersion += 1
  typingListeners.forEach((notify) => notify())
}

function presenceChanged() {
  presenceVersion += 1
  presenceListeners.forEach((notify) => notify())
}

function setConnected(next: boolean) {
  if (connected === next) return
  connected = next
  statusListeners.forEach((notify) => notify())
}

function wanted() {
  return keepAlive || listeners.size > 0 || statusListeners.size > 0 || sumoListeners.size > 0 || battleListeners.size > 0 || siegeListeners.size > 0
}

function connect() {
  window.clearTimeout(retryTimer)
  const token = getUserToken()
  if (socket || !token || !wanted()) return

  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  const ws = new WebSocket(`${scheme}://${window.location.host}/ws`)
  socket = ws
  socketToken = token
  // The token goes in the first frame, not the URL, so it never lands in a server or proxy log.
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }))
  ws.onmessage = (frame) => {
    let event: { type?: string } | null = null
    try {
      event = JSON.parse(String(frame.data))
    } catch {
      return
    }
    if (event?.type === 'ready') {
      // Whatever happened while the connection was down was missed: nothing kept from before can be trusted.
      if (everConnected) forgetAnswers()
      everConnected = true
      retryMs = RECONNECT_MIN_MS
      onlineIds = new Set((event as { online?: string[] }).online || [])
      presenceKnown = true
      presenceChanged()
      setConnected(true)
    } else if (event?.type === 'presence') {
      const { userId, online, lastSeenAt } = event as PresenceEvent
      // Whose turn counts in Doz depends on who is online, and that is part of the kept chat list.
      forgetAnswers('threads')
      if (online) onlineIds.add(userId)
      else onlineIds.delete(userId)
      if (lastSeenAt) lastSeen.set(userId, lastSeenAt)
      presenceChanged()
    } else if (event?.type === 'sumo') {
      sumoListeners.forEach((listener) => listener(event as SumoFrame))
    } else if (event?.type === 'battle') {
      battleListeners.forEach((listener) => listener(event as BattleFrame))
    } else if (event?.type === 'siege') {
      siegeListeners.forEach((listener) => listener(event as SiegeFrame))
    } else if (event?.type === 'typing') {
      const { fromUserId, activity } = event as { fromUserId: string; activity?: string }
      setTyping(fromUserId, activity === 'recording' ? 'recording' : 'typing')
    } else if (event?.type === 'thread') {
      // Signed out or switched account in this tab: this socket still belongs to the old member.
      if (getUserToken() !== socketToken) {
        ws.close()
        return
      }
      // Their message has arrived, so they are no longer "typing" it.
      const thread = event as ThreadEvent
      // A chat changed, and with it possibly the cards it carries, the games waiting for a move and the leaderboard
      // (a game won gives XP): the kept answers are read again when next needed.
      forgetAnswers(...CHAT_ANSWERS)
      if (thread.message?.fromUserId === thread.peerId) setTyping(thread.peerId, null)
      listeners.forEach((listener) => listener(thread))
    }
  }
  ws.onclose = () => {
    if (socket === ws) socket = null
    setConnected(false)
    if (presenceKnown) {
      presenceKnown = false
      onlineIds = new Set()
      presenceChanged()
    }
    if (!wanted()) return
    retryTimer = window.setTimeout(connect, retryMs)
    retryMs = Math.min(retryMs * 2, RECONNECT_MAX_MS)
  }
}

function release() {
  if (wanted()) return
  window.clearTimeout(retryTimer)
  socket?.close()
}

function staffWanted() {
  return staffOrderListeners.size > 0 && Boolean(getAdminToken())
}

/** The admin panel's socket: it only carries new-order alerts, never presence, chat or games. */
function connectStaff() {
  window.clearTimeout(staffRetryTimer)
  const token = getAdminToken()
  if (staffSocket || !token || !staffWanted()) return

  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  const ws = new WebSocket(`${scheme}://${window.location.host}/ws`)
  staffSocket = ws
  staffToken = token
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token, staff: true }))
  ws.onmessage = (frame) => {
    let event: { type?: string } | null = null
    try {
      event = JSON.parse(String(frame.data))
    } catch {
      return
    }
    if (event?.type === 'staff-ready') {
      staffRetryMs = RECONNECT_MIN_MS
    } else if (event?.type === 'order-new') {
      // A different account signed in on this tab: this socket belongs to the earlier staff member.
      if (getAdminToken() !== staffToken) {
        ws.close()
        return
      }
      staffOrderListeners.forEach((listener) => listener(event as NewOrderEvent))
    }
  }
  ws.onclose = () => {
    if (staffSocket === ws) staffSocket = null
    if (!staffWanted()) return
    staffRetryTimer = window.setTimeout(connectStaff, staffRetryMs)
    staffRetryMs = Math.min(staffRetryMs * 2, RECONNECT_MAX_MS)
  }
}

function releaseStaff() {
  if (staffWanted()) return
  window.clearTimeout(staffRetryTimer)
  staffSocket?.close()
}

function subscribeStatus(notify: () => void) {
  statusListeners.add(notify)
  connect()
  return () => {
    statusListeners.delete(notify)
    release()
  }
}

/**
 * Keeps the socket open for as long as a member is signed in, on every page: the open socket is what the server
 * shows to others as "online". Signing in connects, signing out (or switching account) drops the old socket.
 */
export function startRealtime() {
  keepAlive = true
  const onAuthChange = () => {
    if (socket && getUserToken() !== socketToken) socket.close()
    connect()
  }
  window.addEventListener(AUTH_CHANGED_EVENT, onAuthChange)
  connect()
  return () => {
    keepAlive = false
    window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChange)
    release()
  }
}

function subscribePresence(notify: () => void) {
  presenceListeners.add(notify)
  return () => {
    presenceListeners.delete(notify)
  }
}

/**
 * Whether a member is online right now. `online` is undefined while the socket is down (not known), and
 * `lastSeenAt` is set once they were seen going offline during this visit.
 */
export function usePresence(userId: string) {
  useSyncExternalStore(subscribePresence, () => presenceVersion)
  return {
    online: presenceKnown ? onlineIds.has(userId) : undefined,
    lastSeenAt: lastSeen.get(userId),
  }
}

/**
 * For lists of people: a function that says whether a member is online (undefined while the socket is down), and
 * a number that changes whenever anyone's presence does, to re-read data that depends on who is online.
 */
export function usePresenceLookup() {
  const version = useSyncExternalStore(subscribePresence, () => presenceVersion)
  const isOnline = (userId: string) => (presenceKnown ? onlineIds.has(userId) : undefined)
  // When someone was seen going offline during this visit (from the socket); undefined otherwise.
  const lastSeenAt = (userId: string) => lastSeen.get(userId)
  return { isOnline, lastSeenAt, version }
}

/**
 * Tells `peerId` that I am typing (or recording a voice message) to them. Call it on every keystroke, or
 * repeatedly while recording: the same activity is sent at most once every two seconds; a different one at once.
 */
export function sendTyping(peerId: string, activity: PeerActivity = 'typing') {
  const now = Date.now()
  if (socket?.readyState !== WebSocket.OPEN) return
  if (activity === lastTypingSent.activity && now - lastTypingSent.at < TYPING_SEND_GAP_MS) return
  lastTypingSent = { at: now, activity }
  socket.send(JSON.stringify({ type: 'typing', peerId, activity }))
}

function subscribeTyping(notify: () => void) {
  typingListeners.add(notify)
  return () => {
    typingListeners.delete(notify)
  }
}

/** Whether `userId` is typing a message to me right now (not recording one). */
export function useIsTyping(userId: string) {
  return usePeerActivity(userId) === 'typing'
}

/** What `userId` is doing in our chat right now: typing, recording a voice message, or nothing (null). */
export function usePeerActivity(userId: string): PeerActivity | null {
  useSyncExternalStore(subscribeTyping, () => typingVersion)
  return typingTimers.get(userId)?.activity ?? null
}

/** Calls `handler` for every live conversation change while the component is mounted. */
export function useThreadEvents(handler: Listener) {
  // The newest handler is kept in a ref, so re-rendering the page never reopens the subscription.
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const listener: Listener = (event) => latest.current(event)
    listeners.add(listener)
    connect()
    return () => {
      listeners.delete(listener)
      release()
    }
  }, [])
}

/** Calls `handler` for every new online order while the admin panel is mounted and a staff member is signed in. */
export function useNewOrderEvents(handler: OrderListener) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const listener: OrderListener = (event) => latest.current(event)
    staffOrderListeners.add(listener)
    const onAuth = () => {
      if (staffSocket && getAdminToken() !== staffToken) staffSocket.close()
      connectStaff()
    }
    window.addEventListener(ADMIN_AUTH_EVENT, onAuth)
    connectStaff()
    return () => {
      staffOrderListeners.delete(listener)
      window.removeEventListener(ADMIN_AUTH_EVENT, onAuth)
      releaseStaff()
    }
  }, [])
}

/** Whether the live connection is up; pages poll slowly while it is and quickly while it is not. */
export function useRealtimeConnected() {
  return useSyncExternalStore(subscribeStatus, () => connected)
}

/**
 * Sends a frame of the live sumo game to the server (`{ type: 'sumo', gameId, ready, tilt, dash, leave }`).
 * Returns whether it went: with the socket down it is dropped, and the server pauses the match after a moment.
 */
export function sendSumo(frame: { gameId: string; ready?: boolean; tilt?: { x: number; y: number }; dash?: boolean; leave?: boolean }) {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify({ type: 'sumo', ...frame }))
  return true
}

/** Calls `handler` with each frame of the live sumo match `gameId` while the component is mounted. */
export function useSumoFrames(gameId: string | null, handler: (frame: SumoFrame) => void) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!gameId) return
    const listener = (frame: SumoFrame) => {
      if (frame.gameId === gameId) latest.current(frame)
    }
    sumoListeners.add(listener)
    connect()
    return () => {
      sumoListeners.delete(listener)
      release()
    }
  }, [gameId])
}

/**
 * Sends a frame of the live tower battle to the server: `{ type: 'battle', gameId, ready, shot, leave }`, a shot being
 * where the crosshair was on the field and which frame was on the screen (`tick`, carried `ahead` seconds on).
 */
export function sendBattle(frame: { gameId: string; ready?: boolean; shot?: { x: number; y: number; tick: number; ahead: number }; leave?: boolean }) {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify({ type: 'battle', ...frame }))
  return true
}

/** Calls `handler` with each frame of the live tower battle `gameId` while the component is mounted. */
export function useBattleFrames(gameId: string | null, handler: (frame: BattleFrame) => void) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!gameId) return
    const listener = (frame: BattleFrame) => {
      if (frame.gameId === gameId) latest.current(frame)
    }
    battleListeners.add(listener)
    connect()
    return () => {
      battleListeners.delete(listener)
      release()
    }
  }, [gameId])
}

/**
 * Sends a frame of the live slingshot battle to the server: `{ type: 'siege', gameId, ready, throw, leave }`, a throw
 * being its angle and strength as it was let go.
 */
export function sendSiege(frame: { gameId: string; ready?: boolean; throw?: { angle: number; power: number }; leave?: boolean }) {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify({ type: 'siege', ...frame }))
  return true
}

/** Calls `handler` with each frame of the live slingshot battle `gameId` while the component is mounted. */
export function useSiegeFrames(gameId: string | null, handler: (frame: SiegeFrame) => void) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!gameId) return
    const listener = (frame: SiegeFrame) => {
      if (frame.gameId === gameId) latest.current(frame)
    }
    siegeListeners.add(listener)
    connect()
    return () => {
      siegeListeners.delete(listener)
      release()
    }
  }, [gameId])
}
