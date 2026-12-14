import { randomInt } from 'crypto'
import { C4_COLUMNS, C4_ROWS, DOTS_BOXES, DOTS_LINES, RPS_CHOICES, applyMove } from './games.js'
import { BALL_RADIUS, HALF_LENGTH, MOST_SHOT, PIECES, PIECE_RADIUS, playShot } from '../shared/soccer.js'
import * as pool from '../shared/pool.js'
import * as tanks from '../shared/tanks.js'
import * as bg from '../shared/backgammon.js'
import * as chess from '../shared/chess.js'
import * as ck from '../shared/checkers.js'

/**
 * The computer you can play against on the games page (product owner, 2026-11-23). It is an account of its own
 * (BOT_ID), always online, that answers any game waiting for its move; the server plays it (index.js). These
 * are only its choices: pure functions over a game, so they can be tested alone.
 *
 * It plays at the level the member chose (product owner, 2026-11-25), read at each move:
 *  - easy:   half of its moves are any legal move at all, even past a win or a loss it could see;
 *  - medium: it takes a win and blocks a loss when it sees one, and otherwise slips to a plain move now and then
 *            (how it played before there were levels);
 *  - hard:   no slips, and it looks ahead: Doz is played perfectly (it can be drawn, not beaten), four in a row
 *            searches several moves deep, rock-paper-scissors plays against the member's habits in this game.
 * Snakes and ladders is the die alone, the same at every level. Football (2026-11-25) tries shots in the same
 * physics the game uses and takes the one that ends best: easy tries few and aims loosely, hard tries many.
 */

export const BOT_ID = 'planb-computer'
export const BOT_NAME = 'کامپیوتر'

export const BOT_LEVELS = ['easy', 'medium', 'hard']
export const DEFAULT_BOT_LEVEL = 'medium'
/** A level as stored or sent: one of BOT_LEVELS, else the default. */
export const botLevel = (value) => (BOT_LEVELS.includes(value) ? value : DEFAULT_BOT_LEVEL)

/** How often, out of 100, the computer plays a plain move instead of its best one, where it has a choice. */
const SLIP_PERCENT = { easy: 25, medium: 25, hard: 0 }
/** How often, out of 100, an easy computer plays any legal move at all, before thinking. */
const EASY_RANDOM_PERCENT = 50

const pick = (list) => list[randomInt(0, list.length)]
const chance = (percent) => randomInt(0, 100) < percent
const slips = (level) => chance(SLIP_PERCENT[botLevel(level)])
/** An easy computer, half the time, does not think at all. */
const careless = (level) => botLevel(level) === 'easy' && chance(EASY_RANDOM_PERCENT)

// —— Doz (tic-tac-toe): 9 cells, 'X' or 'O'. ——

const DOZ_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
]

/** A cell that completes a line of `mark`, or -1. */
function dozFinishing(board, mark) {
  for (const line of DOZ_LINES) {
    const marks = line.map((i) => board[i])
    if (marks.filter((m) => m === mark).length === 2 && marks.includes(null)) return line[marks.indexOf(null)]
  }
  return -1
}

function dozWinnerOf(board) {
  for (const [a, b, c] of DOZ_LINES) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a]
  return null
}

/**
 * The value of a Doz position for `mark` with `turn` to play, searched to the end: +10 won, -10 lost, 0 drawn,
 * a quicker win (and a slower loss) worth a little more. Nine cells: the whole tree is small.
 */
function dozValue(board, mark, turn, depth) {
  const winner = dozWinnerOf(board)
  if (winner) return winner === mark ? 10 - depth : depth - 10
  if (board.every(Boolean)) return 0
  const next = turn === 'X' ? 'O' : 'X'
  let best = turn === mark ? -Infinity : Infinity
  for (let i = 0; i < 9; i += 1) {
    if (board[i]) continue
    board[i] = turn
    const value = dozValue(board, mark, next, depth + 1)
    board[i] = null
    best = turn === mark ? Math.max(best, value) : Math.min(best, value)
  }
  return best
}

/**
 * The computer's cell in Doz, playing `mark`. Hard: the best by a full search (any of the equally good cells).
 * Otherwise: win, block, the centre, a corner, else any; easy, half the time, any cell at all.
 */
export function dozMove(board, mark, level = DEFAULT_BOT_LEVEL) {
  const other = mark === 'X' ? 'O' : 'X'
  const free = board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0)
  if (careless(level)) return pick(free)
  if (botLevel(level) === 'hard') {
    const scratch = board.slice()
    const scored = free.map((i) => {
      scratch[i] = mark
      const value = dozValue(scratch, mark, other, 1)
      scratch[i] = null
      return { i, value }
    })
    const best = Math.max(...scored.map((s) => s.value))
    return pick(scored.filter((s) => s.value === best).map((s) => s.i))
  }
  const win = dozFinishing(board, mark)
  if (win >= 0) return win
  const block = dozFinishing(board, other)
  if (block >= 0) return block
  if (slips(level)) return pick(free)
  if (board[4] === null) return 4
  const corners = [0, 2, 6, 8].filter((i) => board[i] === null)
  return corners.length ? pick(corners) : pick(free)
}

// —— Four in a row. ——

/** The row a disc dropped in `col` lands on, or -1 when the column is full. */
function c4Landing(board, col) {
  for (let row = C4_ROWS - 1; row >= 0; row -= 1) if (!board[row * C4_COLUMNS + col]) return row
  return -1
}

function c4WinsAt(board, row, col, owner) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let count = 1
    for (const sign of [1, -1]) {
      let r = row + dr * sign
      let c = col + dc * sign
      while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLUMNS && board[r * C4_COLUMNS + c] === owner) {
        count += 1
        r += dr * sign
        c += dc * sign
      }
    }
    if (count >= 4) return true
  }
  return false
}

/** Whether a disc of `owner` in `col` wins at once. */
function c4Winning(board, col, owner) {
  const row = c4Landing(board, col)
  return row >= 0 && c4WinsAt(board, row, col, owner)
}

/** How many plies the hard computer looks ahead in four in a row (its moves and the member's). */
const C4_DEPTH = 6
const C4_WIN = 1_000_000
/** The columns, middle first: the search tries the likeliest good moves first, so it can skip more. */
const C4_ORDER = [...Array(C4_COLUMNS).keys()].sort((a, b) => Math.abs(a - (C4_COLUMNS - 1) / 2) - Math.abs(b - (C4_COLUMNS - 1) / 2))

/**
 * How good a position looks for `me` when the search stops: every line of four cells that only one player
 * holds counts for them, more the fuller it is; the middle column counts a little.
 */
function c4Score(board, me, them) {
  let score = 0
  const at = (r, c) => board[r * C4_COLUMNS + c]
  const middle = Math.floor(C4_COLUMNS / 2)
  for (let r = 0; r < C4_ROWS; r += 1) {
    if (at(r, middle) === me) score += 3
    else if (at(r, middle) === them) score -= 3
  }
  const WEIGHT = [0, 1, 4, 40]
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    for (let r = 0; r < C4_ROWS; r += 1) {
      for (let c = 0; c < C4_COLUMNS; c += 1) {
        const endR = r + dr * 3
        const endC = c + dc * 3
        if (endR < 0 || endR >= C4_ROWS || endC < 0 || endC >= C4_COLUMNS) continue
        let mine = 0
        let theirs = 0
        for (let k = 0; k < 4; k += 1) {
          const cell = at(r + dr * k, c + dc * k)
          if (cell === me) mine += 1
          else if (cell === them) theirs += 1
        }
        if (mine && !theirs) score += WEIGHT[mine] ?? 0
        else if (theirs && !mine) score -= (WEIGHT[theirs] ?? 0) * 1.2
      }
    }
  }
  return score
}

/** Minimax with alpha-beta: the value of the position for `me`, `turn` to play, `depth` plies left. */
function c4Search(board, me, them, turn, depth, alpha, beta) {
  const open = C4_ORDER.filter((c) => c4Landing(board, c) >= 0)
  if (!open.length) return 0
  if (depth === 0) return c4Score(board, me, them)
  const other = turn === me ? them : me
  let best = turn === me ? -Infinity : Infinity
  for (const col of open) {
    const row = c4Landing(board, col)
    board[row * C4_COLUMNS + col] = turn
    // A win now ends the search here, sooner wins counting for more.
    const value = c4WinsAt(board, row, col, turn)
      ? (turn === me ? C4_WIN : -C4_WIN) * (depth + 1)
      : c4Search(board, me, them, other, depth - 1, alpha, beta)
    board[row * C4_COLUMNS + col] = null
    if (turn === me) {
      best = Math.max(best, value)
      alpha = Math.max(alpha, value)
    } else {
      best = Math.min(best, value)
      beta = Math.min(beta, value)
    }
    if (beta <= alpha) break
  }
  return best
}

/**
 * The computer's column. Hard: the best a C4_DEPTH-ply search finds (middle first among equals). Otherwise: win
 * now; else stop the other player winning now; else a column that does not hand them a win on the cell above,
 * nearer the middle the better; easy, half the time, any column at all.
 */
export function connect4Move(board, me, them, level = DEFAULT_BOT_LEVEL) {
  const open = [...Array(C4_COLUMNS).keys()].filter((c) => c4Landing(board, c) >= 0)
  if (careless(level)) return pick(open)
  const win = open.find((c) => c4Winning(board, c, me))
  if (win !== undefined) return win
  const block = open.find((c) => c4Winning(board, c, them))
  if (block !== undefined) return block
  if (botLevel(level) === 'hard') {
    const scratch = board.slice()
    let bestCol = C4_ORDER.find((c) => open.includes(c))
    let bestValue = -Infinity
    for (const col of C4_ORDER) {
      if (!open.includes(col)) continue
      const row = c4Landing(scratch, col)
      scratch[row * C4_COLUMNS + col] = me
      const value = c4Search(scratch, me, them, them, C4_DEPTH - 1, -Infinity, Infinity)
      scratch[row * C4_COLUMNS + col] = null
      if (value > bestValue) {
        bestValue = value
        bestCol = col
      }
    }
    return bestCol
  }
  const safe = open.filter((c) => {
    const row = c4Landing(board, c)
    if (row === 0) return true
    const after = board.slice()
    after[row * C4_COLUMNS + c] = me
    return !c4Winning(after, c, them)
  })
  const choices = safe.length ? safe : open
  if (slips(level)) return pick(choices)
  const middle = (C4_COLUMNS - 1) / 2
  const best = Math.min(...choices.map((c) => Math.abs(c - middle)))
  return pick(choices.filter((c) => Math.abs(c - middle) === best))
}

// —— Rock, paper, scissors. ——

const BEATEN_BY = { rock: 'paper', paper: 'scissors', scissors: 'rock' }

/**
 * The computer's choice. Easy and medium: a fair random one (nothing is seen before choosing). Hard: against
 * the member's habit in this game: what beats their most frequent choice so far, while there is one (a tie, or
 * no rounds yet: random).
 */
export function rpsMove(level = DEFAULT_BOT_LEVEL, theirPicks = []) {
  if (botLevel(level) !== 'hard' || !theirPicks.length) return pick(RPS_CHOICES)
  const counts = Object.fromEntries(RPS_CHOICES.map((c) => [c, theirPicks.filter((p) => p === c).length]))
  const most = Math.max(...Object.values(counts))
  const habits = RPS_CHOICES.filter((c) => counts[c] === most)
  return habits.length === 1 ? BEATEN_BY[habits[0]] : pick(RPS_CHOICES)
}

// —— Dots and boxes: the same line numbering as games.js. ——

const H_LINES = (DOTS_BOXES + 1) * DOTS_BOXES

function boxLines(row, col) {
  const n = DOTS_BOXES
  return [row * n + col, (row + 1) * n + col, H_LINES + row * (n + 1) + col, H_LINES + row * (n + 1) + col + 1]
}

/** How many sides each box has drawn, as a list over the boxes. */
function sidesDrawn(lines) {
  const sides = []
  for (let row = 0; row < DOTS_BOXES; row += 1) {
    for (let col = 0; col < DOTS_BOXES; col += 1) sides.push(boxLines(row, col).filter((l) => lines[l]).length)
  }
  return sides
}

/** The boxes (as indices) a line is a side of. */
function boxesOf(line) {
  const out = []
  for (let row = 0; row < DOTS_BOXES; row += 1) {
    for (let col = 0; col < DOTS_BOXES; col += 1) if (boxLines(row, col).includes(line)) out.push(row * DOTS_BOXES + col)
  }
  return out
}

/**
 * How many boxes the other player takes in a row after `line` is drawn: they close every box they can, one
 * after another (closing one lets them go again), until none is left with three sides.
 */
function boxesHandedOver(lines, line) {
  const drawn = lines.slice()
  drawn[line] = true
  let taken = 0
  for (;;) {
    const sides = sidesDrawn(drawn)
    const next = drawn.findIndex((d, l) => !d && boxesOf(l).some((b) => sides[b] === 3))
    if (next < 0) return taken
    taken += boxesOf(next).filter((b) => sides[b] === 3).length
    drawn[next] = true
  }
}

/**
 * The computer's line: one that closes a box (it then goes again); else one that does not give the other
 * player a box (no box left with three sides); else, every line giving something away: medium the one that
 * leaves the fewest boxes ready to close (how it played before levels), hard the one after which the other player
 * can take the fewest boxes in a row. Easy, half the time, any line at all.
 */
export function dotsMove(lines, level = DEFAULT_BOT_LEVEL) {
  const free = [...Array(DOTS_LINES).keys()].filter((l) => !lines[l])
  if (careless(level)) return pick(free)
  const sides = sidesDrawn(lines)
  const closing = free.filter((l) => boxesOf(l).some((b) => sides[b] === 3))
  if (closing.length) return pick(closing)
  const safe = free.filter((l) => boxesOf(l).every((b) => sides[b] < 2))
  if (safe.length) return pick(safe)
  const cost =
    botLevel(level) === 'hard'
      ? (l) => boxesHandedOver(lines, l)
      : (l) => boxesOf(l).filter((b) => sides[b] === 2).length
  const costs = free.map((l) => [l, cost(l)])
  const least = Math.min(...costs.map(([, c]) => c))
  return pick(costs.filter(([, c]) => c === least).map(([l]) => l))
}

/** How the computer plays football at each level: how many shots it tries, and how far off its aim may slip. */
const SOCCER_STYLE = {
  easy: { powers: [0.6, 0.9], offsets: [0], slip: 0.12, tries: 8 },
  medium: { powers: [0.55, 0.85], offsets: [-0.05, 0, 0.05], slip: 0.06, tries: 18 },
  hard: { powers: [0.45, 0.7, 1], offsets: [-0.08, -0.04, 0, 0.04, 0.08], slip: 0, tries: 75 },
}

/**
 * The computer's football shot, `{ piece, x, y }` as a member's would be. For each of its pieces it aims to strike
 * the ball towards the other goal (and, failing that, at the ball itself), at a few strengths and slightly different
 * angles; it plays each out (shared/soccer.js) and takes the one that leaves the ball best: a goal most of all, an
 * own goal never, else the ball as near the other goal and as far from its own as it can.
 */
export function soccerMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  const style = SOCCER_STYLE[botLevel(level)]
  const mine = game.challengerId === me
  // The goal it attacks: the challenger attacks the top one (y < 0).
  const attack = mine ? -1 : 1
  const target = { x: 0, y: attack * (HALF_LENGTH + 0.1) }
  const ball = game.ball
  const start = { pieces: game.pieces, ball }
  const toward = { x: target.x - ball.x, y: target.y - ball.y }
  const reach = Math.hypot(toward.x, toward.y) || 1
  // Where a piece must strike the ball to send it at the goal: just behind it, on the far side from the goal.
  const strike = { x: ball.x - (toward.x / reach) * (PIECE_RADIUS + BALL_RADIUS) * 0.9, y: ball.y - (toward.y / reach) * (PIECE_RADIUS + BALL_RADIUS) * 0.9 }
  const candidates = []
  game.pieces[me].forEach((p, piece) => {
    for (const aim of [strike, ball]) {
      const base = Math.atan2(aim.y - p.y, aim.x - p.x)
      for (const offset of style.offsets) for (const power of style.powers) candidates.push({ piece, angle: base + offset, power })
    }
  })
  // Easy and medium look at only some of them.
  const tried = candidates.length <= style.tries ? candidates : candidates.sort(() => rand() - 0.5).slice(0, style.tries)
  let best = null
  for (const c of tried) {
    const shot = { x: Math.cos(c.angle) * c.power * MOST_SHOT, y: Math.sin(c.angle) * c.power * MOST_SHOT }
    const index = (mine ? 0 : PIECES) + c.piece
    const { end, goal } = playShot(start, game.challengerId, game.opponentId, index, shot)
    const scored = goal === (mine ? 'top' : 'bottom')
    const conceded = goal && !scored
    // How far the ball got towards the other goal (positive is good), and how near it is to its own.
    const gain = (end.ball.y - ball.y) * attack
    const danger = Math.max(0, 1 - Math.hypot(end.ball.x, end.ball.y + attack * HALF_LENGTH))
    const value = scored ? 100 : conceded ? -100 : gain * 2 - danger * 3 - Math.abs(end.ball.x) * 0.3
    if (!best || value > best.value) best = { ...c, value }
  }
  // The aim slips a little at the easier levels.
  const angle = best.angle + (rand() * 2 - 1) * style.slip
  return { piece: best.piece, x: Math.cos(angle) * best.power * MOST_SHOT, y: Math.sin(angle) * best.power * MOST_SHOT }
}

/** How the computer plays billiards at each level: strengths, how many shots it tries, and how far its aim slips. */
const POOL_STYLE = {
  easy: { powers: [0.45], offsets: [0], tries: 6, slip: 0.035 },
  medium: { powers: [0.35, 0.6], offsets: [-0.004, 0, 0.004], tries: 22, slip: 0.012 },
  hard: { powers: [0.3, 0.5, 0.75], offsets: [-0.006, -0.003, 0, 0.003, 0.006], tries: 60, slip: 0 },
}

/**
 * The computer's billiards strike, `{ x, y }` as a member's would be. For each ball it may play (its group, the 8
 * once that is cleared, any on an open table) and each pocket it aims the cue ball at the spot that sends that ball
 * at the pocket (the "ghost ball"), at a few strengths and hair's-breadth angles; it plays each out
 * (shared/pool.js) and takes the best: the game won most of all, a loss never, its balls down, no fouls.
 */
export function poolMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  const style = POOL_STYLE[botLevel(level)]
  const balls = game.balls
  const cue = balls.find((b) => b.n === 0)
  const mine = game.groups[me]
  const left = mine ? balls.filter((b) => pool.groupOf(b.n) === mine).length : 1
  const playable = balls.filter((b) => b.n !== 0 && (mine ? (left ? pool.groupOf(b.n) === mine : b.n === 8) : b.n !== 8))
  const candidates = []
  if (!game.shots) {
    // The break: straight at the rack, as hard as it likes.
    for (const offset of [-0.01, 0, 0.01]) candidates.push({ angle: Math.atan2(pool.FOOT_SPOT.y - cue.y, pool.FOOT_SPOT.x - cue.x) + offset, power: 1 })
  }
  for (const ball of playable) {
    for (const pocket of pool.POCKETS) {
      const toPocket = Math.hypot(pocket.x - ball.x, pocket.y - ball.y) || 1
      const ghost = { x: ball.x - ((pocket.x - ball.x) / toPocket) * 2 * pool.R, y: ball.y - ((pocket.y - ball.y) / toPocket) * 2 * pool.R }
      const base = Math.atan2(ghost.y - cue.y, ghost.x - cue.x)
      for (const offset of style.offsets) for (const power of style.powers) candidates.push({ angle: base + offset, power })
    }
  }
  // Easy and medium look at only some of them.
  const tried = candidates.length <= style.tries ? candidates : candidates.sort(() => rand() - 0.5).slice(0, style.tries)
  let best = null
  for (const c of tried) {
    const shot = { x: Math.cos(c.angle) * c.power * pool.MOST_SHOT, y: Math.sin(c.angle) * c.power * pool.MOST_SHOT }
    const trial = structuredClone(game)
    trial.turnUserId = me
    // Tried on a copy, by the same rules as a real shot.
    applyMove(trial, me, shot, {})
    let value = 0
    if (trial.status === 'finished') value = trial.winner === me ? 1000 : -1000
    else {
      const foul = trial.lastShot.foul
      const myGroup = trial.groups[me]
      const down = trial.lastShot.dropped.filter((n) => n !== 0 && n !== 8)
      value = down.filter((n) => !myGroup || pool.groupOf(n) === myGroup).length * 10 - down.filter((n) => myGroup && pool.groupOf(n) !== myGroup).length * 4
      if (foul) value -= 8
      if (trial.turnUserId === me) value += 3
    }
    value += rand() * 0.5
    if (!best || value > best.value) best = { ...c, value }
  }
  const angle = best.angle + (rand() * 2 - 1) * style.slip
  return { x: Math.cos(angle) * best.power * pool.MOST_SHOT, y: Math.sin(angle) * best.power * pool.MOST_SHOT }
}

/** How the computer plays tanks at each level: how far its aim and strength slip from the best it found. */
const TANK_STYLE = {
  easy: { angleSlip: 9, powerSlip: 0.1 },
  medium: { angleSlip: 3.5, powerSlip: 0.04 },
  hard: { angleSlip: 0.8, powerSlip: 0.01 },
}

/**
 * The computer's tank turn, `{ drive, angle, power }` as a member's would be. It stays where it is and tries the
 * angles and strengths a gunner would (shared/tanks.js plays each out, with this turn's wind), keeping the one that
 * lands nearest the other tank, never one that would hit itself; then its aim slips by its level.
 */
export function tanksMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  const style = TANK_STYLE[botLevel(level)]
  const them = Object.keys(game.tanks).find((id) => id !== me)
  const mine = game.tanks[me]
  const target = game.tanks[them]
  const list = Object.entries(game.tanks).map(([id, t]) => ({ id, x: t.x, hp: t.hp }))
  const towards = target.x < mine.x ? 1 : 0
  const ty = tanks.tankY(game.terrain, target.x) - tanks.TANK_H / 2
  let best = null
  for (let a = 15; a <= 85; a += 2.5) {
    const angle = towards ? 180 - a : a
    for (let power = 0.35; power <= 1.001; power += 0.025) {
      const flight = tanks.flyShell(game.terrain, list, me, tanks.muzzle(game.terrain, mine.x, angle), tanks.launch(angle, power), game.wind)
      if (!flight.impact) continue
      if (flight.tank === me || Math.hypot(flight.impact.x - mine.x, flight.impact.y - tanks.tankY(game.terrain, mine.x)) < tanks.BLAST * 1.6) continue
      const miss = flight.tank === them ? 0 : Math.hypot(flight.impact.x - target.x, flight.impact.y - ty)
      if (!best || miss < best.miss) best = { angle, power, miss }
    }
  }
  if (!best) best = { angle: towards ? 135 : 45, power: 0.7, miss: 1 }
  return {
    drive: 0,
    angle: Math.round((best.angle + (rand() * 2 - 1) * style.angleSlip) * 10) / 10,
    power: Math.max(0.15, Math.min(1, best.power + (rand() * 2 - 1) * style.powerSlip)),
  }
}

// —— Backgammon (2026-11-25): the computer throws, then weighs every turn the rules allow (shared/backgammon.js). ——

/**
 * How likely a lone checker is to be hit from `d` points away, out of 36 throws (direct and with both dice; 0
 * beyond 12, rare enough to leave out).
 */
const SHOT_ODDS = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3]

/** How the computer plays backgammon at each level: how often it plays any turn at all, and how loosely it weighs. */
const BG_STYLE = {
  easy: { anyTurn: 35, noise: 9 },
  medium: { anyTurn: 8, noise: 4 },
  hard: { anyTurn: 0, noise: 0 },
}

/**
 * How good `pos` is for `side`, in about pips: the race (how far each still has to go), the chance of a lone
 * checker being hit and sent back, points made (two or more), most of all at home and in a row (a prime), and the
 * other's checkers waiting on the bar.
 */
export function backgammonValue(pos, side) {
  const them = bg.otherSide(side)
  let value = bg.pips(pos, them) - bg.pips(pos, side) + pos.off[side] * 1.5 + pos.bar[them] * 4
  // Where the other's checkers are, as distances they can still travel: who can still reach a point of mine.
  const theirs = []
  for (let j = 0; j < bg.POINTS; j += 1) if (bg.mine(pos, them, j)) theirs.push(j)
  let run = 0
  for (let i = 0; i < bg.POINTS; i += 1) {
    const n = bg.mine(pos, side, i)
    // Points walked the way `side` moves, so `run` counts made points in a row.
    const at = side === 'c' ? i : bg.POINTS - 1 - i
    const here = bg.mine(pos, side, at)
    run = here >= 2 ? run + 1 : 0
    if (run >= 3) value += run * 0.8
    if (n >= 2) value += bg.distance(side, i) <= 6 ? 3 : bg.distance(side, i) >= 19 ? 1.5 : 1
    if (n !== 1) continue
    // A lone checker: the best shot any of theirs (or one on their bar) has at it.
    let odds = 0
    const reach = (d) => {
      if (d > 0 && d < SHOT_ODDS.length) odds = Math.max(odds, SHOT_ODDS[d])
    }
    for (const j of theirs) reach(them === 'o' ? i - j : j - i)
    if (pos.bar[them]) reach(them === 'o' ? i + 1 : bg.POINTS - i)
    // Hit, it goes back to the start: the way it has come is lost, and a turn spent coming in.
    value -= (odds / 36) * (25 - bg.distance(side, i) + 6)
  }
  return value
}

/**
 * The computer's backgammon move, as a member's would be: `{ roll: true }` before its throw, then `{ moves }`, the
 * turn (of those the rules allow) that leaves it best placed, loosened by its level.
 */
export function backgammonMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  if (!game.dice) return { roll: true }
  const side = me === game.challengerId ? 'c' : 'o'
  const style = BG_STYLE[botLevel(level)]
  const allowed = bg.turns(game.board, side, game.dice)
  if (rand() * 100 < style.anyTurn) return { moves: allowed[Math.floor(rand() * allowed.length)] }
  // Many turns end the same way (the same moves in another order): each ending weighed once.
  const weighed = new Map()
  let best = null
  for (const turn of allowed) {
    const end = turn.reduce((pos, m) => bg.apply(pos, side, m), game.board)
    const key = `${end.points.join(',')}|${end.bar.c},${end.bar.o}|${end.off.c},${end.off.o}`
    if (!weighed.has(key)) weighed.set(key, backgammonValue(end, side))
    const value = weighed.get(key) + (rand() * 2 - 1) * style.noise
    if (!best || value > best.value) best = { turn, value }
  }
  return { moves: best.turn }
}

// —— Chess (2026-11-29): the computer looks a few moves ahead (shared/chess.js) and takes the line that leaves it
// best off: what is on the board, each piece where it does most. ——

/** What a piece is worth, in hundredths of a pawn. */
const CHESS_WORTH = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }

/**
 * Where each kind of piece does well, in hundredths of a pawn, by square as white sees the board (row 0 is the far
 * rank); black reads them upside down. The well-known "simplified evaluation" tables: pawns forward and in the
 * middle, knights off the rim, rooks on the seventh, the king tucked away behind its pawns.
 */
const CHESS_PLACE = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
  // With the queens gone and little left, the king comes out to the middle.
  kEnd: [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50,
  ],
}

const CHESS_MATE = 100000

/** The longest the computer may think over one chess or checkers move (milliseconds): the server plays for everyone at once. */
const THINK_MS = 220

/** A search's budget: so many positions, and no longer than THINK_MS. */
const thinking = (positions) => ({ left: positions, seen: 0, until: performance.now() + THINK_MS })

/**
 * Looks one move ahead, then two, and so on up to `depth`, and answers with the deepest look that was finished: a
 * look cut short by the budget weighed some moves further than others, and is not to be trusted.
 */
function deepen(depth, budget, look) {
  let best = null
  for (let d = 1; d <= depth; d += 1) {
    const found = look(d)
    if (best && budget.left <= 0) break
    best = found
  }
  return best
}

/** One more position looked at; the clock is read now and then, and past its time the budget is spent. */
function tick(budget) {
  budget.left -= 1
  budget.seen += 1
  if (budget.seen % 128 === 0 && performance.now() > budget.until) budget.left = 0
}

/** How good `pos` is for the side to play, in hundredths of a pawn. */
export function chessValue(pos) {
  let white = 0
  let heavy = 0
  for (const piece of pos.board) if (piece && 'nbrq'.includes(chess.kindOf(piece))) heavy += CHESS_WORTH[chess.kindOf(piece)]
  const ending = heavy <= 2600
  for (let i = 0; i < 64; i += 1) {
    const piece = pos.board[i]
    if (!piece) continue
    const kind = chess.kindOf(piece)
    const isWhite = chess.colourOf(piece) === 'w'
    const table = kind === 'k' && ending ? CHESS_PLACE.kEnd : CHESS_PLACE[kind]
    // Black reads the tables upside down: the same file, the rows mirrored.
    const value = CHESS_WORTH[kind] + table[isWhite ? i : i ^ 56]
    white += isWhite ? value : -value
  }
  return pos.turn === 'w' ? white : -white
}

/** Moves tried in the order most likely to cut the search short: what takes the most with the least first. */
function chessOrdered(pos, list) {
  const weight = (m) => {
    const victim = chess.taken(pos, m)
    return (victim ? CHESS_WORTH[chess.kindOf(victim)] * 10 - CHESS_WORTH[chess.kindOf(pos.board[m.from])] : 0) + (m.promo === 'q' ? 8000 : 0)
  }
  return list.map((m) => ({ m, w: weight(m) })).sort((a, b) => b.w - a.w).map((x) => x.m)
}

/** Past the search's depth: only captures are played on, until the board is quiet, so a piece left hanging is seen. */
function chessQuiet(pos, alpha, beta, budget) {
  const stand = chessValue(pos)
  if (stand >= beta || budget.left <= 0) return stand
  let best = stand
  alpha = Math.max(alpha, stand)
  for (const move of chessOrdered(pos, chess.moves(pos).filter((m) => chess.taken(pos, m) || m.promo))) {
    tick(budget)
    const value = -chessQuiet(chess.apply(pos, move), -beta, -alpha, budget)
    if (value > best) best = value
    if (best > alpha) alpha = best
    if (alpha >= beta) break
  }
  return best
}

/** The best the side to play can reach from `pos` looking `depth` moves on (negamax with alpha-beta). */
function chessSearch(pos, depth, alpha, beta, budget, ply) {
  const list = chess.moves(pos)
  // Mated sooner is worse, so the computer takes the quickest mate and puts off its own.
  if (!list.length) return chess.inCheck(pos) ? -CHESS_MATE + ply : 0
  if (pos.half >= 100 || chess.bare(pos.board)) return 0
  if (depth <= 0 || budget.left <= 0) return chessQuiet(pos, alpha, beta, budget)
  let best = -Infinity
  for (const move of chessOrdered(pos, list)) {
    tick(budget)
    const value = -chessSearch(chess.apply(pos, move), depth - 1, -beta, -alpha, budget, ply + 1)
    if (value > best) best = value
    if (best > alpha) alpha = best
    if (alpha >= beta) break
  }
  return best
}

/** How the computer plays chess at each level: how far it looks, how loosely it weighs (hundredths of a pawn), how much it may look at. */
const CHESS_STYLE = {
  easy: { depth: 1, noise: 120, budget: 2000 },
  medium: { depth: 2, noise: 30, budget: 20000 },
  hard: { depth: 3, noise: 0, budget: 45000 },
}

/**
 * The computer's chess move, as a member's would be: `{ from, to, promo }`. Easy, half the time, any legal move at
 * all; otherwise the move its search likes best, loosened by its level (hard: three moves deep, and on through the
 * captures).
 */
export function chessMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  const pos = game.pos
  const list = chess.moves(pos)
  const send = (m) => ({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) })
  if (careless(level)) return send(pick(list))
  const style = CHESS_STYLE[botLevel(level)]
  const budget = thinking(style.budget)
  const ordered = chessOrdered(pos, list)
  const found = deepen(style.depth, budget, (depth) => {
    let best = null
    let alpha = -Infinity
    for (const move of ordered) {
      // With noise in the weighing the window stays open, so every move gets its true value before it is loosened.
      const value = -chessSearch(chess.apply(pos, move), depth - 1, -Infinity, style.noise ? Infinity : -alpha, budget, 1)
      const weighed = value + (rand() * 2 - 1) * style.noise
      if (!best || weighed > best.value) best = { move, value: weighed }
      if (value > alpha) alpha = value
    }
    return best
  })
  return send(found.move)
}

// —— Checkers (2026-11-29): the same looking ahead, over shared/checkers.js. ——

/**
 * How good `board` is for `side`: a man 100 and a king 160, a man worth more the nearer it is to being crowned,
 * the back row kept (it stops the other's men being crowned), and the middle held.
 */
export function checkersValue(board, side) {
  let value = 0
  for (let i = 0; i < 64; i += 1) {
    const piece = board[i]
    if (!piece) continue
    const owner = ck.sideOf(piece)
    const row = i >> 3
    const col = i & 7
    // How far a man has come: 0 on its own back row, 7 where it is crowned.
    const forward = owner === 'c' ? 7 - row : row
    let worth = ck.isKing(piece) ? 160 : 100 + forward * 4 + (forward === 0 ? 8 : 0)
    if (col >= 2 && col <= 5 && row >= 2 && row <= 5) worth += 4
    value += owner === side ? worth : -worth
  }
  return value
}

const CHECKERS_WIN = 100000

function checkersSearch(board, side, depth, alpha, beta, ply, budget) {
  const list = ck.turns(board, side)
  if (!list.length) return -CHECKERS_WIN + ply
  tick(budget)
  // The server plays for everyone at once: past its budget the search stops looking further and weighs what it sees.
  if (budget.left <= 0 && depth > 0) depth = 0
  if (depth <= 0) {
    // Not in the middle of an exchange: a jump waiting is played out first.
    if (!list[0].taken.length) return checkersValue(board, side)
    depth = 1
  }
  let best = -Infinity
  for (const turn of list) {
    const value = -checkersSearch(ck.apply(board, turn), ck.otherSide(side), depth - 1, -beta, -alpha, ply + 1, budget)
    if (value > best) best = value
    if (best > alpha) alpha = best
    if (alpha >= beta) break
  }
  return best
}

/** How the computer plays checkers at each level: how many turns it looks ahead, how loosely it weighs, how much it may look at. */
const CHECKERS_STYLE = {
  easy: { depth: 2, noise: 60, budget: 2000 },
  medium: { depth: 4, noise: 12, budget: 15000 },
  hard: { depth: 8, noise: 0, budget: 45000 },
}

/**
 * The computer's checkers turn, as a member's would be: `{ from, path }`. Easy, half the time, any turn the rules
 * allow; otherwise the one its search likes best, loosened by its level.
 */
export function checkersMove(game, me, level = DEFAULT_BOT_LEVEL, rand = Math.random) {
  const side = me === game.challengerId ? 'c' : 'o'
  const list = ck.turns(game.board, side)
  const send = (t) => ({ from: t.from, path: t.path })
  if (list.length === 1 || careless(level)) return send(pick(list))
  const style = CHECKERS_STYLE[botLevel(level)]
  const budget = thinking(style.budget)
  const found = deepen(style.depth, budget, (depth) => {
    let best = null
    let alpha = -Infinity
    for (const turn of list) {
      const value = -checkersSearch(ck.apply(game.board, turn), ck.otherSide(side), depth - 1, -Infinity, style.noise ? Infinity : -alpha, 1, budget)
      const weighed = value + (rand() * 2 - 1) * style.noise
      if (!best || weighed > best.value) best = { turn, value: weighed }
      if (value > alpha) alpha = value
    }
    return best
  })
  return send(found.turn)
}
