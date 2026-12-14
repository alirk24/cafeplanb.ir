/**
 * Blocking and reporting between members (product owner, 2026-11-22).
 *
 * A block is kept on the member who blocked (`user.blocked`: [{ userId, at }]) and works both ways: neither of the
 * two sees the other's skills, projects or chat, and neither can send the other a message, a request or a game.
 * Nothing is deleted: unblocking brings it all back as it was. Only the one who blocked can unblock; the other is
 * never told, they just stop seeing that person.
 *
 * A report goes to the staff (admin › گزارش‌ها) with the reason, what the reporter wrote and, when made from a
 * message, that message as it was then.
 */

export const REPORT_REASONS = {
  spam: 'هرزنامه یا تبلیغ',
  harassment: 'مزاحمت یا توهین',
  inappropriate: 'محتوای نامناسب',
  scam: 'کلاهبرداری',
  fake: 'حساب جعلی',
  other: 'دلیل دیگر',
}

/** The people I blocked. */
export function blockedByMe(user) {
  return Array.isArray(user?.blocked) ? user.blocked : []
}

/** Everyone hidden from `userId`: those they blocked and those who blocked them. */
export function hiddenFrom(db, userId) {
  const hidden = new Set()
  for (const user of db.users || []) {
    if (user.id === userId) for (const b of blockedByMe(user)) hidden.add(b.userId)
    else if (blockedByMe(user).some((b) => b.userId === userId)) hidden.add(user.id)
  }
  return hidden
}

/** Whether `a` and `b` are kept apart by a block, and from whose side: 'me' (a blocked b), 'them', or null. */
export function blockBetween(db, a, b) {
  const userA = (db.users || []).find((u) => u.id === a)
  if (blockedByMe(userA).some((x) => x.userId === b)) return 'me'
  const userB = (db.users || []).find((u) => u.id === b)
  if (blockedByMe(userB).some((x) => x.userId === a)) return 'them'
  return null
}
