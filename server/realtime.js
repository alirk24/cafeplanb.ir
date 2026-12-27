import { execFile } from 'node:child_process'
import net from 'node:net'
import { WebSocketServer } from 'ws'

/** A socket that has not said who it is within this long is closed. */
const AUTH_TIMEOUT_MS = 10_000
/** Dead connections (a phone that went to sleep) are found by a ping this often. */
const HEARTBEAT_MS = 30_000
const MAX_AUTH_BYTES = 2_000
/** A socket's "is typing" frames are passed on at most this often. */
const TYPING_MIN_GAP_MS = 1_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/**
 * A member whose last socket closed is still shown online for this long. A page reload or a short network drop
 * reconnects well inside it, so they do not flicker offline and online again for everyone else.
 */
const OFFLINE_GRACE_MS = 5_000
/** Close code for a socket ended because its member signed out. */
const SIGNED_OUT = 4001
/**
 * Local-network presence: a signed-in member stays online after closing the app for as long as their device
 * answers on the local network. Each tracked device is pinged this often, and is taken to have left the network
 * after this many pings in a row without an answer (a sleeping phone misses some, so one miss means nothing).
 */
const PROBE_MS = 15_000
const MAX_MISSES = 8
const PING_TIMEOUT_MS = 1_500
const ARP_TIMEOUT_MS = 1_000

/** userId -> the open sockets of that member (one per tab or device). */
const socketsByUser = new Map()
/** staffId -> the open sockets of that staff member, for admin-panel order alerts. */
const staffSockets = new Map()
/** userId -> the timer that will announce them offline, while the grace period runs. */
const offlineTimers = new Map()
/** Called with (userId, isoTime) when a member really goes offline, to record when they were last seen. */
let recordLastSeen = () => {}
/** Called with (staff, permission) to decide which staff may get an admin event. */
let staffCan = () => false
/** Called with a staff token, returning its staff record (or null). */
let findStaffByToken = () => null
/**
 * userId -> the device they last opened the app from: { ip, mac, loopback, answered, misses }. Kept in memory
 * only; addresses are never written to the database. `answered` turns true once the device has answered a ping,
 * which is what makes it trackable: on a network that blocks ping, presence falls back to the open socket.
 */
const devices = new Map()
let maxMisses = MAX_MISSES
/** Test accounts that are shown online no matter what (nobody is signed in as them). */
let alwaysOnline = new Set()

/** Replaces the set of always-online accounts and tells everyone connected about the ones that changed. */
export function setAlwaysOnline(userIds) {
  const next = new Set(userIds)
  const added = [...next].filter((id) => !isOnline(id))
  const removed = [...alwaysOnline].filter((id) => !next.has(id))
  alwaysOnline = next
  for (const userId of added) broadcast({ type: 'presence', userId, online: true })
  for (const userId of removed) {
    if (!isOnline(userId)) broadcast({ type: 'presence', userId, online: false })
  }
}

/**
 * Presence: a member is online while one of their sockets is open, while its short grace period runs, or while
 * the device they signed in on is still on the local network. Signing out ends all three at once.
 */
export function isOnline(userId) {
  return (
    alwaysOnline.has(userId) ||
    socketsByUser.has(userId) ||
    offlineTimers.has(userId) ||
    devices.has(userId)
  )
}

function onlineUserIds() {
  return [
    ...new Set([...alwaysOnline, ...socketsByUser.keys(), ...offlineTimers.keys(), ...devices.keys()]),
  ]
}

function plainIp(address) {
  return String(address || '').replace(/^::ffff:/, '')
}

function isLoopback(ip) {
  return ip === '::1' || ip.startsWith('127.')
}

function isPrivateV4(ip) {
  if (!net.isIPv4(ip)) return false
  const [a, b] = ip.split('.').map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

/**
 * The browser's address. Behind the dev proxy (or any reverse proxy on this machine) the socket comes from
 * loopback and the real address is in X-Forwarded-For; that header is only believed from loopback, so a member
 * cannot claim someone else's address.
 */
function clientIp(req) {
  const direct = plainIp(req.socket.remoteAddress)
  const forwarded = req.headers['x-forwarded-for']
  if (isLoopback(direct) && typeof forwarded === 'string' && forwarded) {
    const first = plainIp(forwarded.split(',')[0].trim())
    if (net.isIP(first)) return first
  }
  return direct
}

function run(command, args, timeout) {
  return new Promise((resolve) => {
    // execFile, never a shell: the address is an argument, and it was validated as an IPv4 address first.
    execFile(command, args, { timeout }, (error, stdout) => resolve({ ok: !error, stdout: String(stdout || '') }))
  })
}

async function ping(ip) {
  return (await run('ping', ['-c', '1', ip], PING_TIMEOUT_MS)).ok
}

/** The hardware address the network has for an IP, to notice when the IP was handed to another device. */
async function macOf(ip) {
  const { stdout } = await run('arp', ['-n', ip], ARP_TIMEOUT_MS)
  return /\b([0-9a-f]{1,2}(?::[0-9a-f]{1,2}){5})\b/i.exec(stdout)?.[1].toLowerCase() || null
}

function trackDevice(userId, ip) {
  if (isLoopback(ip)) {
    // The server's own machine is always on its network.
    devices.set(userId, { ip, mac: null, loopback: true, answered: true, misses: 0 })
    return
  }
  if (!isPrivateV4(ip)) {
    devices.delete(userId) // not a local-network address: only the open socket can say they are here
    return
  }
  const known = devices.get(userId)
  if (known?.ip === ip) known.misses = 0
  else devices.set(userId, { ip, mac: null, loopback: false, answered: false, misses: 0 })
  probeDevice(userId)
}

async function probeDevice(userId) {
  const device = devices.get(userId)
  if (!device || device.loopback || device.probing) return
  device.probing = true
  const alive = await ping(device.ip)
  const mac = alive ? await macOf(device.ip) : null
  device.probing = false
  if (devices.get(userId) !== device) return // signed out or moved to another address meanwhile
  const sameDevice = !(device.mac && mac && mac !== device.mac)
  if (alive && sameDevice) {
    device.answered = true
    device.misses = 0
    if (mac) device.mac = mac
    return
  }
  device.misses += 1
  // While the app is open the socket itself proves they are here; the count only matters once it is closed.
  if (socketsByUser.has(userId)) return
  if (!sameDevice || device.misses >= maxMisses || !device.answered) {
    devices.delete(userId)
    if (!offlineTimers.has(userId)) goOffline(userId)
  }
}

function broadcast(event) {
  const frame = JSON.stringify(event)
  for (const sockets of socketsByUser.values()) {
    for (const socket of sockets) {
      if (socket.readyState === socket.OPEN) socket.send(frame)
    }
  }
}

/** Sends each signed-in staff member the event allowed by their role. */
export function notifyStaff(event, permission = null) {
  for (const sockets of staffSockets.values()) {
    for (const socket of sockets) {
      if (permission && !staffCan(socket.staff, permission)) continue
      const visible = typeof event === 'function' ? event(socket.staff) : event
      if (visible && socket.readyState === socket.OPEN) socket.send(JSON.stringify(visible))
    }
  }
}

function goOffline(userId) {
  clearTimeout(offlineTimers.get(userId))
  offlineTimers.delete(userId)
  if (alwaysOnline.has(userId)) return
  if (socketsByUser.has(userId) || devices.has(userId)) return // back, or still on the local network
  const lastSeenAt = new Date().toISOString()
  recordLastSeen(userId, lastSeenAt)
  broadcast({ type: 'presence', userId, online: false, lastSeenAt })
}

/** Signing out (or deleting the account) ends every socket of that member and shows them offline at once. */
export function disconnectUser(userId) {
  const sockets = socketsByUser.get(userId)
  const wasOnline = isOnline(userId)
  socketsByUser.delete(userId)
  devices.delete(userId)
  for (const socket of sockets || []) {
    socket.userId = null // its close handler must not start a grace period
    socket.close(SIGNED_OUT, 'signed out')
  }
  if (wasOnline) goOffline(userId)
}

/**
 * Live updates over a WebSocket at `/ws`. The browser cannot set a header on a socket, so the first frame is
 * `{ "type": "auth", "token": "…" }` with the member's token (it never goes in the URL, where it would be logged).
 * The socket carries server-to-browser events; everything a member does that is stored still goes through the
 * HTTP API. After signing in a browser sends `{ "type": "typing", "peerId": "…" }`, which is passed straight on
 * to that member and never stored. It may say `"activity": "recording"` (a voice message being recorded,
 * 2026-11-23); anything else counts as typing. Any other frame goes to the handler `onFrames` has for its type
 * (`{ sumo: (userId, frame) => … }`, the live game, 2026-11-25), with the member who sent it; others are dropped.
 */
export function attachRealtime(
  server,
  findUserByToken,
  {
    onLastSeen,
    mayTalk,
    onFrames = {},
    probeMs = PROBE_MS,
    misses = MAX_MISSES,
    findStaffByToken: findStaff,
    staffCan: canStaff,
  } = {},
) {
  if (onLastSeen) recordLastSeen = onLastSeen
  if (findStaff) findStaffByToken = findStaff
  if (canStaff) staffCan = canStaff
  if (mayTalk) mayTalkTo = mayTalk
  frameHandlers = onFrames
  maxMisses = misses
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_AUTH_BYTES })

  wss.on('connection', (socket, req) => {
    const ip = clientIp(req)
    socket.isAlive = true
    socket.userId = null
    const authTimer = setTimeout(() => socket.close(4401, 'auth timeout'), AUTH_TIMEOUT_MS)

    socket.on('pong', () => {
      socket.isAlive = true
    })

    socket.on('message', (raw) => {
      if (socket.userId) {
        routeFrame(socket, raw)
        return
      }
      let frame = null
      try {
        frame = JSON.parse(String(raw))
      } catch {
        // Not JSON: treated as a failed sign-in below.
      }
      // Staff sign in to the same socket with their own token to get admin alerts. They are not members,
      // so they get no presence, chat or game traffic; only events sent to staff through notifyStaff().
      const staff = frame?.type === 'auth' && frame.staff === true ? findStaffByToken(frame.token) : null
      if (staff) {
        clearTimeout(authTimer)
        socket.staff = staff
        socket.staffId = staff.id
        if (!staffSockets.has(staff.id)) staffSockets.set(staff.id, new Set())
        staffSockets.get(staff.id).add(socket)
        socket.send(JSON.stringify({ type: 'staff-ready' }))
        return
      }
      const user = frame?.type === 'auth' ? findUserByToken(frame.token) : null
      if (!user) {
        socket.close(4401, 'unauthorized')
        return
      }
      clearTimeout(authTimer)
      socket.userId = user.id
      const cameOnline = !isOnline(user.id)
      // Back within the grace period: nobody was told they left, so nobody is told they are back.
      clearTimeout(offlineTimers.get(user.id))
      offlineTimers.delete(user.id)
      if (!socketsByUser.has(user.id)) socketsByUser.set(user.id, new Set())
      socketsByUser.get(user.id).add(socket)
      trackDevice(user.id, ip)
      // The newcomer gets everyone who is online now; changes after this arrive as `presence` events.
      socket.send(JSON.stringify({ type: 'ready', online: onlineUserIds() }))
      if (cameOnline) broadcast({ type: 'presence', userId: user.id, online: true })
    })

    socket.on('close', () => {
      clearTimeout(authTimer)
      if (socket.staffId) {
        const open = staffSockets.get(socket.staffId)
        open?.delete(socket)
        if (open?.size === 0) staffSockets.delete(socket.staffId)
        return
      }
      const sockets = socket.userId ? socketsByUser.get(socket.userId) : null
      if (!sockets) return
      sockets.delete(socket)
      if (sockets.size > 0) return
      const userId = socket.userId
      socketsByUser.delete(userId)
      // A device that answers on the local network keeps its member online; the pings decide when they left.
      if (devices.get(userId)?.answered) return
      devices.delete(userId)
      const timer = setTimeout(() => goOffline(userId), OFFLINE_GRACE_MS)
      timer.unref()
      offlineTimers.set(userId, timer)
    })

    socket.on('error', () => socket.terminate())
  })

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate()
        continue
      }
      socket.isAlive = false
      socket.ping()
    }
  }, HEARTBEAT_MS)
  heartbeat.unref()
  const prober = setInterval(() => {
    for (const userId of devices.keys()) probeDevice(userId)
  }, probeMs)
  prober.unref()
  wss.on('close', () => {
    clearInterval(heartbeat)
    clearInterval(prober)
  })
  return wss
}

/** Whether one member's "typing" may reach another (the server says no across a block). */
let mayTalkTo = () => true

/** Handlers for the frames a signed-in browser may send besides "typing", by type (see attachRealtime). */
let frameHandlers = {}

function routeFrame(socket, raw) {
  let frame = null
  try {
    frame = JSON.parse(String(raw))
  } catch {
    return
  }
  if (frame?.type === 'typing') passTyping(socket, frame)
  else if (typeof frame?.type === 'string' && Object.hasOwn(frameHandlers, frame.type)) {
    frameHandlers[frame.type](socket.userId, frame)
  }
}

function passTyping(socket, frame) {
  const now = Date.now()
  if (now - (socket.lastTypingAt || 0) < TYPING_MIN_GAP_MS) return
  if (frame?.type !== 'typing' || typeof frame.peerId !== 'string' || !UUID.test(frame.peerId)) return
  if (frame.peerId === socket.userId) return
  if (!mayTalkTo(socket.userId, frame.peerId)) return
  socket.lastTypingAt = now
  const activity = frame.activity === 'recording' ? 'recording' : 'typing'
  sendToUser(frame.peerId, { type: 'typing', fromUserId: socket.userId, activity })
}

/** Sends `event` to every open socket of a member (nothing when they have none). */
export function sendToUser(userId, event) {
  const sockets = socketsByUser.get(userId)
  if (!sockets) return
  const frame = JSON.stringify(event)
  for (const socket of sockets) {
    if (socket.readyState === socket.OPEN) socket.send(frame)
  }
}

/**
 * Tells both members of a conversation that it changed. Each gets the other's id as `peerId` (the chat they would
 * open) and, when one message was added or changed, that message; without it the browser re-reads the thread.
 */
export function notifyConversation(conv, message = null, deletedId = null) {
  const [a, b] = conv?.userIds || []
  if (!a || !b) return
  // `deletedId` names a message that was removed, so an open chat can drop it at once.
  const extra = deletedId ? { deletedId } : {}
  sendToUser(a, { type: 'thread', peerId: b, message, ...extra })
  sendToUser(b, { type: 'thread', peerId: a, message, ...extra })
}
