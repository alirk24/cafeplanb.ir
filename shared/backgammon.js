/**
 * Backgammon, تخته نرد (product owner, 2026-11-25): the usual game for two, fifteen checkers each, two dice.
 *
 * This file is what the server (which holds the dice and judges each turn, server/games.js) and the app (which shows
 * the moves a player may make, and plays the other's back) must agree on. The board is 24 points, numbered 0 to 23
 * from the challenger's side: the challenger ('c') moves down, from 23 towards 0, with their home on 0 to 5, and
 * bears off below 0; the other player ('o') moves up, home on 18 to 23, and bears off above 23. `points[i]` is how
 * many checkers stand on point i: more than 0 the challenger's, less than 0 the other's. A checker hit goes to its
 * owner's bar, and must come back in (onto the far side of the board) before any other of theirs moves.
 *
 * A move is `{ from, to, die }`: `from` a point or 'bar', `to` a point or 'off'. A turn uses both dice (four moves
 * with a double) if it can, else as many as it can, and if only one of two different dice can be played, the
 * higher one, as the rules say; `turns` lists every turn allowed, and the server accepts only one of them.
 */

export const POINTS = 24
export const CHECKERS = 15
const SIGN = { c: 1, o: -1 }

/** The starting position: on each side two on the far corner, five in the middle of the far side, three, five at home. */
export function start() {
  const points = Array(POINTS).fill(0)
  for (const [at, n] of [
    [23, 2],
    [12, 5],
    [7, 3],
    [5, 5],
  ]) {
    points[at] = n
    points[POINTS - 1 - at] = -n
  }
  return { points, bar: { c: 0, o: 0 }, off: { c: 0, o: 0 } }
}

export const otherSide = (side) => (side === 'c' ? 'o' : 'c')

/** How many of `side`'s checkers stand on point `i` (never negative). */
export const mine = (pos, side, i) => Math.max(0, pos.points[i] * SIGN[side])

/** How far point `i` is from where `side` bears off: 1 for the last point of their home, 24 for the far corner. */
export const distance = (side, i) => (side === 'c' ? i + 1 : POINTS - i)

/** The point `die` away from where `side` comes in from the bar. */
const entry = (side, die) => (side === 'c' ? POINTS - die : die - 1)

/** Whether all of `side`'s checkers are home (none on the bar, none outside the home board): they may bear off. */
function allHome(pos, side) {
  if (pos.bar[side]) return false
  for (let i = 0; i < POINTS; i += 1) if (mine(pos, side, i) && distance(side, i) > 6) return false
  return true
}

/** Whether `side` may land on point `to`: empty, their own, or a single checker of the other's (a hit). */
const open = (pos, side, to) => mine(pos, otherSide(side), to) < 2

/** Every single move `side` can make with one die. */
export function singleMoves(pos, side, die) {
  const moves = []
  const hits = (to) => mine(pos, otherSide(side), to) === 1
  if (pos.bar[side]) {
    const to = entry(side, die)
    if (open(pos, side, to)) moves.push({ from: 'bar', to, die, hit: hits(to) })
    return moves
  }
  const home = allHome(pos, side)
  // The farthest checker from bearing off: a higher die may bear off a checker only with none farther back.
  let farthest = 0
  if (home) for (let i = 0; i < POINTS; i += 1) if (mine(pos, side, i)) farthest = Math.max(farthest, distance(side, i))
  for (let i = 0; i < POINTS; i += 1) {
    if (!mine(pos, side, i)) continue
    const left = distance(side, i) - die
    if (left > 0) {
      const to = side === 'c' ? i - die : i + die
      if (open(pos, side, to)) moves.push({ from: i, to, die, hit: hits(to) })
    } else if (home && (left === 0 || distance(side, i) === farthest)) {
      moves.push({ from: i, to: 'off', die, hit: false })
    }
  }
  return moves
}

/** The position after `side` makes `move` (a new one; `pos` is left as it was). */
export function apply(pos, side, move) {
  const next = { points: pos.points.slice(), bar: { ...pos.bar }, off: { ...pos.off } }
  const s = SIGN[side]
  if (move.from === 'bar') next.bar[side] -= 1
  else next.points[move.from] -= s
  if (move.to === 'off') next.off[side] += 1
  else {
    if (next.points[move.to] === -s) {
      // A hit: the lone checker there goes to its owner's bar.
      next.points[move.to] = 0
      next.bar[otherSide(side)] += 1
    }
    next.points[move.to] += s
  }
  return next
}

/** The dice to play: two, or four of one with a double. */
export const diceToPlay = (dice) => (dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : [dice[0], dice[1]])

/**
 * Every turn `side` may play with `dice`: lists of moves, each using as many dice as can be used, and the higher die
 * when only one of two different dice can be played. An empty list in the result is a turn with no move at all.
 */
export function turns(pos, side, dice) {
  const found = []
  const walk = (at, left, done) => {
    let moved = false
    const tried = new Set()
    for (let k = 0; k < left.length; k += 1) {
      const die = left[k]
      if (tried.has(die)) continue
      tried.add(die)
      const rest = left.slice(0, k).concat(left.slice(k + 1))
      for (const move of singleMoves(at, side, die)) {
        moved = true
        walk(apply(at, side, move), rest, done.concat([move]))
      }
    }
    if (!moved) found.push(done)
  }
  walk(pos, diceToPlay(dice), [])
  const most = Math.max(...found.map((t) => t.length))
  let allowed = found.filter((t) => t.length === most)
  if (most === 1 && dice[0] !== dice[1]) {
    const high = Math.max(dice[0], dice[1])
    if (allowed.some((t) => t[0].die === high)) allowed = allowed.filter((t) => t[0].die === high)
  }
  return allowed
}

/** The same move, from where to where (the die is told by the two, the hit by the board). */
const sameMove = (a, b) => a.from === b.from && a.to === b.to && a.die === b.die

/** Whether `moves` is one of the turns allowed, in that order. */
export const isAllowed = (allowed, moves) => allowed.some((t) => t.length === moves.length && t.every((m, i) => sameMove(m, moves[i])))

/** The turns allowed that begin with `moves` (what is left to choose from, part way through a turn). */
export const continuing = (allowed, moves) => allowed.filter((t) => t.length >= moves.length && moves.every((m, i) => sameMove(m, t[i])))

/** How far `side` still has to go: every checker's distance from bearing off (the bar counts as 25). */
export function pips(pos, side) {
  let sum = pos.bar[side] * 25
  for (let i = 0; i < POINTS; i += 1) sum += mine(pos, side, i) * distance(side, i)
  return sum
}

/**
 * How the game was won when `side` has borne off all fifteen: 1, an ordinary win; 2, a gammon (مارس), the loser
 * having borne off none; 3, a backgammon, the loser also still having one on the bar or in the winner's home.
 */
export function winKind(pos, side) {
  const loser = otherSide(side)
  if (pos.off[loser] > 0) return 1
  if (pos.bar[loser]) return 3
  for (let i = 0; i < POINTS; i += 1) if (mine(pos, loser, i) && distance(side, i) <= 6) return 3
  return 2
}

/**
 * What the moves a player has in hand (made on their own screen, not yet sent) belong to: this throw of this turn
 * of this game (`game` is the server's, server/games.js). It must change when the turn is played: the board the
 * server then sends already holds those moves, and laying them over it again puts checkers where none are (the
 * fault of 2026-11-29: the key was the throw alone, which stays the same until the other player throws).
 */
export const handKey = (game) => `${game.id}:${game.rolls}:${game.turns}`
