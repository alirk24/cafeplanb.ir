/**
 * The members' panel (product owner, 2026-11-27): a page of its own (/#/panel), apart from the staff panel, with its
 * own sign-in, that shows the members' data as a table. One account. Its password is kept only as a salted scrypt
 * hash (staff.js does the hashing and the comparing); PANEL_USER and PANEL_PASSWORD_HASH in the environment take
 * the place of the built-in pair, so the password can be changed on the server without a new release.
 *
 * Sessions live in memory: a restart signs the panel out. What a row shows is chosen here, field by field, so
 * nothing secret (the sign-in token, the password hash, the invite code) ever leaves the server.
 */

import { randomBytes } from 'node:crypto'
import { latinKeys } from './latinKeys.js'
import { loginBlocked, noteFailedLogin, staffPasswordMatch } from './staff.js'

const BUILT_IN_USER = 'hamed_kzy'
const BUILT_IN_HASH = 'scrypt$0f17bad3a149394549d500fee765ec9b$ed72a1553235f84c6c3a48414465b23cddb0052ab6054dac2e610e49d6c77caf'

/** How long a sign-in lasts. */
export const PANEL_SESSION_MS = 12 * 60 * 60_000

const sessions = new Map()

const account = () => ({
  user: process.env.PANEL_USER || BUILT_IN_USER,
  hash: process.env.PANEL_PASSWORD_HASH || BUILT_IN_HASH,
})

/**
 * A sign-in: a new session's token, or why not. `address` is the caller's; tries are counted per address and per
 * username, as the staff panel's are, and a run of wrong ones locks both out for a while.
 */
export function panelLogin(username, password, address, now = Date.now()) {
  const name = latinKeys(String(username || '')).trim().toLowerCase()
  const keys = [`panel-ip:${address}`, `panel-user:${name}`]
  if (loginBlocked(keys)) return { error: 'تلاش‌های ناموفق زیاد بود؛ کمی بعد دوباره امتحان کنید', status: 429 }
  const { user, hash } = account()
  const ok = name === user.toLowerCase() && staffPasswordMatch(hash, String(password || '')) !== null
  if (!ok) {
    noteFailedLogin(keys)
    return { error: 'نام کاربری یا رمز درست نیست', status: 401 }
  }
  const token = randomBytes(32).toString('hex')
  sessions.set(token, now + PANEL_SESSION_MS)
  return { token }
}

/** Whether `token` is a live session (an expired one is forgotten as it is asked about). */
export function panelSession(token, now = Date.now()) {
  if (typeof token !== 'string' || !token) return false
  const until = sessions.get(token)
  if (!until) return false
  if (until <= now) {
    sessions.delete(token)
    return false
  }
  return true
}

export function panelLogout(token) {
  sessions.delete(token)
}

/**
 * The members as the panel's table shows them, newest first, and what they come to. `profilesOf(userId)` gives a
 * member's skill profiles (their orders may be kept on one); `botId` is the computer's account, left out.
 */
export function memberRows(db, { profilesOf, botId, now = Date.now() }) {
  const orders = db.orders || []
  const rows = (db.users || [])
    .filter((u) => u.id !== botId && !u.bot)
    .map((u) => {
      const profiles = profilesOf(u.id)
      const profileIds = new Set(profiles.map((p) => p.id))
      const theirs = orders.filter((o) => o.status !== 'cancelled' && (o.userId === u.id || (o.profileId && profileIds.has(o.profileId))))
      return {
        id: u.id,
        name: u.name || '',
        contact: u.contact || '',
        verified: Boolean(u.contactVerifiedAt),
        createdAt: u.createdAt || null,
        lastLoginAt: u.lastLoginAt || null,
        lastSeenAt: u.lastSeenAt || null,
        skills: [...new Set([...profiles.map((p) => p.skillName), u.skillName].filter(Boolean))],
        xp: typeof u.xp === 'number' ? u.xp : 0,
        invited: u.inviteCount || 0,
        clubUntil: u.clubUntil && new Date(u.clubUntil).getTime() > now ? u.clubUntil : null,
        orders: theirs.length,
        spent: theirs.reduce((sum, o) => sum + (Number(o.total) || 0), 0),
        sms: u.smsNotifications !== false,
        seeded: Boolean(u.autoCreated),
      }
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const weekAgo = now - 7 * 24 * 60 * 60_000
  const recent = (iso) => Boolean(iso) && new Date(iso).getTime() >= weekAgo
  return {
    members: rows,
    summary: {
      total: rows.length,
      joinedThisWeek: rows.filter((r) => recent(r.createdAt)).length,
      activeThisWeek: rows.filter((r) => recent(r.lastSeenAt) || recent(r.lastLoginAt)).length,
      verified: rows.filter((r) => r.verified).length,
      club: rows.filter((r) => r.clubUntil).length,
      spent: rows.reduce((sum, r) => sum + r.spent, 0),
    },
  }
}
