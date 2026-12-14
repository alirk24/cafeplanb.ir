/**
 * The one-player tilt games (product owner, 2026-11-25: just for fun, no XP) and the largest score each can
 * believably reach: balance in milliseconds (an hour), the tightrope walk in centimetres (100 km), ball and holes
 * in levels cleared (the levels there are, with room for more), the sniper in points (a minute's round cannot
 * come near ten thousand). A higher score is better in each.
 */
export const SOLO_GAMES = { balance: 60 * 60 * 1000, tightrope: 10_000_000, holes: 100, sniper: 10_000 }

/** A member's best in each one-player game; balance's best was kept apart before the others came. */
export function soloBestOf(user) {
  const best = { ...(user.soloBest || {}) }
  best.balance = Math.max(best.balance || 0, user.balanceBest || 0)
  return Object.fromEntries(Object.keys(SOLO_GAMES).map((game) => [game, best[game] || 0]))
}

/** Keeps `score` as the member's best in `game` when it is better. Returns an error, or null. */
export function keepSoloBest(user, game, score) {
  if (!Object.hasOwn(SOLO_GAMES, game)) return 'بازی ناشناخته است'
  if (!Number.isInteger(score) || score < 0 || score > SOLO_GAMES[game]) return 'امتیاز نامعتبر است'
  const best = soloBestOf(user)
  if (score > best[game]) user.soloBest = { ...best, [game]: score }
  return null
}
