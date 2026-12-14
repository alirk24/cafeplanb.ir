import { randomInt } from 'crypto'

/**
 * Members' XP (product owner, 2026-11-24): every member has a whole number of points, `xp`, and the app shows the
 * ten with the most. The café club's members imported on 2026-11-24 bring the XP their club account had
 * (`clubImport.xp`); everyone else starts at 0. XP is earned by activities (ACTIVITIES), each worth what the owner
 * sets in the panel; the first is inviting someone who signs up with your invite code.
 */

export const LEADERBOARD_SIZE = 10

/** A whole, non-negative number of points; anything else counts as 0. */
const points = (value) => {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * What earns XP, and what the owner sees about each in the panel. More are to come (product owner, 2026-11-24);
 * each starts at 0 points until the owner sets it.
 */
export const ACTIVITIES = {
  invite: { label: 'دعوت کاربر', description: 'وقتی کسی با کد دعوت یک عضو ثبت‌نام کند، به همان عضو داده می‌شود.' },
  mission: {
    label: 'انجام ماموریت',
    description: 'وقتی کافه تصویری را که عضو برای یک ماموریت فرستاده تأیید کند، به همان عضو داده می‌شود.',
  },
  gameWin: {
    label: 'برد در بازی',
    description: 'به برندهٔ هر بازی با یک عضو دیگر داده می‌شود (دوز، چهار در یک ردیف، سنگ کاغذ قیچی، نقطه‌ها و خانه‌ها، مارپله). مساوی و بازی با کامپیوتر امتیاز ندارند.',
  },
}
export const MAX_ACTIVITY_POINTS = 100_000

/** Each activity's points, as the owner set them (0 for any not set). */
export function activityPoints(db) {
  const saved = db.settings?.xpRules || {}
  return Object.fromEntries(Object.keys(ACTIVITIES).map((key) => [key, points(saved[key])]))
}

/**
 * The owner's new points per activity (`{ invite: 20 }`), checked: only known activities, whole numbers from 0 to
 * MAX_ACTIVITY_POINTS. Returns the rules to save, or why not.
 */
export function readActivityPoints(body) {
  const rules = {}
  for (const [key, value] of Object.entries(body || {})) {
    if (!ACTIVITIES[key]) return { error: 'فعالیت ناشناخته است' }
    const n = Number(value)
    if (!Number.isInteger(n) || n < 0 || n > MAX_ACTIVITY_POINTS) {
      return { error: `امتیاز «${ACTIVITIES[key].label}» باید عددی بین ۰ و ${MAX_ACTIVITY_POINTS.toLocaleString('fa-IR')} باشد` }
    }
    rules[key] = n
  }
  return { rules }
}

// —— Invite codes: every member has one, PB- and seven letters or digits, as the café club's codes were. ——

const INVITE_CODE = /^PB-[A-Z0-9]{7}$/
const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

/** A code as typed: spaces gone, upper case. The app has already turned Persian keys into Latin ones. */
export const normalizeInviteCode = (raw) => String(raw || '').replace(/\s+/g, '').toUpperCase()

function newInviteCode(taken) {
  for (;;) {
    let code = 'PB-'
    for (let i = 0; i < 7; i += 1) code += CODE_CHARS[randomInt(CODE_CHARS.length)]
    if (!taken.has(code)) return code
  }
}

/** Gives `user` an invite code of their own if they have none; `db` is read for the codes already taken. */
export function giveInviteCode(db, user) {
  if (user.bot || user.inviteCode) return false
  const taken = new Set((db.users || []).map((u) => u.inviteCode).filter(Boolean))
  // An imported club member keeps the code they already handed out, while it is free.
  const kept = normalizeInviteCode(user.clubImport?.inviteCode)
  user.inviteCode = INVITE_CODE.test(kept) && !taken.has(kept) ? kept : newInviteCode(taken)
  return true
}

/** Every member without an invite code gets one (at start). Returns how many did. */
export function ensureInviteCodes(db) {
  let given = 0
  for (const user of db.users || []) if (giveInviteCode(db, user)) given += 1
  return given
}

/** The member whose invite code this is, or null. */
export function inviterByCode(db, raw) {
  const code = normalizeInviteCode(raw)
  if (!INVITE_CODE.test(code)) return null
  return (db.users || []).find((u) => !u.bot && u.inviteCode === code) || null
}

/** A mission approved for `member` (missions.js): they get the "mission" activity's points. Returns how many. */
export function creditMission(db, member) {
  const given = activityPoints(db).mission
  member.xp = points(member.xp) + given
  return given
}

/**
 * Who won a finished game, by account: Doz records its winner by mark (X is whoever started), the others by
 * account. Null while it runs, and for a draw.
 */
export function winnerOf(game) {
  if (game?.status !== 'finished' || !game.winner || game.winner === 'draw') return null
  if (game.winner === 'X') return game.challengerId
  if (game.winner === 'O') return game.opponentId
  return game.winner
}

/**
 * A game just ended: its winner gets the "game win" activity's points, once (`game.xpCredited` remembers it, so
 * a game seen again gives nothing). A game against the computer (`botId`) gives nothing: it can be beaten again
 * and again, which would make XP a matter of patience. Returns the points given.
 */
export function creditGameWin(db, game, botId) {
  if (!game || game.xpCredited) return 0
  const winnerId = winnerOf(game)
  if (!winnerId || game.challengerId === botId || game.opponentId === botId) return 0
  const winner = (db.users || []).find((u) => u.id === winnerId && !u.bot)
  if (!winner) return 0
  const given = activityPoints(db).gameWin
  winner.xp = points(winner.xp) + given
  // Noted even when the activity is worth 0, so a value set later does not reach back to games already over.
  game.xpCredited = { userId: winnerId, points: given }
  return given
}

/**
 * `newcomer` signed up with `inviter`'s code: noted on both (who invited them; how many they invited), and the
 * inviter gets the invite activity's points. Returns the points given.
 */
export function recordInvite(db, inviter, newcomer, now = new Date().toISOString()) {
  const given = activityPoints(db).invite
  newcomer.invitedBy = inviter.id
  newcomer.invitedAt = now
  inviter.inviteCount = (inviter.inviteCount || 0) + 1
  inviter.xp = points(inviter.xp) + given
  return given
}

/**
 * Gives every member an `xp` once: the imported club XP for those who have it, else 0. A member who already has
 * one keeps it. Returns how many were given one (0: nothing changed). The computer player is not a member.
 */
export function ensureXp(db) {
  let given = 0
  for (const user of db.users || []) {
    if (user.bot || typeof user.xp === 'number') continue
    user.xp = points(user.clubImport?.xp)
    given += 1
  }
  return given
}

/**
 * The leaderboard as `viewerId` sees it: the LEADERBOARD_SIZE members with the most XP (ties: the earlier
 * member first), only those with some XP, leaving out anyone a block keeps apart from the viewer (`hidden`) and
 * the computer; and the viewer's own rank and XP among everyone shown that way (rank null with no XP).
 * `present(user)` turns a member into what the app is sent about them.
 */
export function leaderboard(db, viewerId, hidden, present) {
  const ranked = (db.users || [])
    .filter((u) => !u.bot && !hidden.has(u.id) && points(u.xp) > 0)
    .sort(
      (a, b) => points(b.xp) - points(a.xp) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
    )
  const top = ranked.slice(0, LEADERBOARD_SIZE).map((u, i) => ({ rank: i + 1, xp: points(u.xp), ...present(u) }))
  const mine = ranked.findIndex((u) => u.id === viewerId)
  const viewer = (db.users || []).find((u) => u.id === viewerId)
  return { top, me: { rank: mine >= 0 ? mine + 1 : null, xp: points(viewer?.xp) } }
}
