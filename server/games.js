/**
 * The chat's newer two-player games (product owner, 2026-11-23): four in a row, rock-paper-scissors (best of
 * three) and dots and boxes; sumo (2026-11-25), played live, whose physics is in sumo.js; and football with discs
 * (2026-11-25), whose physics is shared with the app (shared/soccer.js); and billiards, eight-ball (2026-11-25), its
 * physics shared the same way (shared/pool.js); the tower battle (2026-11-25), two snipers played live
 * (battleLive.js, shared/battle.js); tanks (2026-11-25), taking turns on ground that craters (shared/tanks.js); and backgammon
 * (2026-11-25), its rules shared with the app (shared/backgammon.js), the dice thrown here; and chess and checkers
 * (2026-11-29), their rules shared the same way (shared/chess.js, shared/checkers.js). Like snakes and
 * ladders, everything that decides a game happens here; the app only draws what the game says and sends a move.
 * Pure rules over a game object, so they can be tested alone; the routes in index.js find the game, call these,
 * and save.
 *
 * Every game has: id, kind, status ('active' | 'finished'), challengerId (who started, and moves first),
 * opponentId, turnUserId (null when finished, and in rock-paper-scissors and sumo, where both play at once) and
 * winner (a user id, 'draw', or null while it runs).
 */

import { GOALS_TO_WIN, LEAST_SHOT, MOST_PASSES, PIECES, clampShot, kickOff, placeForShot, playShot } from '../shared/soccer.js'
import * as pool from '../shared/pool.js'
import * as tanks from '../shared/tanks.js'
import * as bg from '../shared/backgammon.js'
import * as chess from '../shared/chess.js'
import * as ck from '../shared/checkers.js'
import * as siege from '../shared/siege.js'
import { createHash, randomInt } from 'node:crypto'

export const NEW_GAME_KINDS = ['connect4', 'rps', 'dots', 'sumo', 'soccer', 'pool', 'battle', 'tanks', 'backgammon', 'chess', 'checkers', 'siege']

/** Doz games came first and carry no kind. */
export const kindOf = (game) => game?.kind || 'doz'

const other = (game, userId) => (userId === game.challengerId ? game.opponentId : game.challengerId)

// —— Four in a row: 7 columns, 6 rows; a disc drops to the lowest free cell of its column. ——

export const C4_COLUMNS = 7
export const C4_ROWS = 6

/** The cell index of column `col` in row `row`, row 0 being the top. */
const c4Index = (row, col) => row * C4_COLUMNS + col

/** Whether the disc just placed at (row, col) makes four in a line with its owner's other discs. */
function c4Wins(board, row, col) {
  const owner = board[c4Index(row, col)]
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let count = 1
    for (const sign of [1, -1]) {
      let r = row + dr * sign
      let c = col + dc * sign
      while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLUMNS && board[c4Index(r, c)] === owner) {
        count += 1
        r += dr * sign
        c += dc * sign
      }
    }
    if (count >= 4) return true
  }
  return false
}

// —— Rock, paper, scissors: best of three; both choose, then both choices show. ——

export const RPS_CHOICES = ['rock', 'paper', 'scissors']
export const RPS_WINS_NEEDED = 2
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' }

// —— Dots and boxes: 4 x 4 boxes, so 5 x 5 dots. Lines are numbered: the horizontal ones first, row by row
// (5 rows of 4), then the vertical ones (4 rows of 5). A player who closes a box goes again. ——

export const DOTS_BOXES = 4
const H_LINES = (DOTS_BOXES + 1) * DOTS_BOXES
export const DOTS_LINES = H_LINES * 2

/** The four lines around box (row, col). */
function boxLines(row, col) {
  const n = DOTS_BOXES
  return [row * n + col, (row + 1) * n + col, H_LINES + row * (n + 1) + col, H_LINES + row * (n + 1) + col + 1]
}

/** The boxes a line is a side of. */
function boxesOfLine(line) {
  const n = DOTS_BOXES
  const boxes = []
  if (line < H_LINES) {
    const row = Math.floor(line / n)
    const col = line % n
    if (row > 0) boxes.push([row - 1, col])
    if (row < n) boxes.push([row, col])
  } else {
    const v = line - H_LINES
    const row = Math.floor(v / (n + 1))
    const col = v % (n + 1)
    if (col > 0) boxes.push([row, col - 1])
    if (col < n) boxes.push([row, col])
  }
  return boxes
}

/** A fresh game of `kind` between the two; the starter moves first. */
export function newGame(kind, id, challengerId, opponentId) {
  const base = { id, kind, status: 'active', challengerId, opponentId, turnUserId: challengerId, winner: null }
  if (kind === 'connect4') return { ...base, board: Array(C4_COLUMNS * C4_ROWS).fill(null), lastMove: null }
  if (kind === 'rps') {
    // Choices wait on the conversation (hidden), not here: this message goes to both people.
    return { ...base, turnUserId: null, rounds: [], chosen: [], score: { [challengerId]: 0, [opponentId]: 0 } }
  }
  if (kind === 'dots') {
    return { ...base, lines: Array(DOTS_LINES).fill(null), boxes: Array(DOTS_BOXES * DOTS_BOXES).fill(null) }
  }
  if (kind === 'sumo') {
    // Played live, both at once (sumo.js, sumoLive.js): no turns; only each round's result is kept here.
    return { ...base, turnUserId: null, rounds: [], score: { [challengerId]: 0, [opponentId]: 0 } }
  }
  if (kind === 'soccer') {
    // The challenger kicks off. `lastShot` is the shot before (who, which piece, how hard, from where everything
    // stood), so both phones can play it out; `shots` counts them, so each new one is told from the last.
    // `passes`: how many passes in a row the player to shoot has made (shared/soccer.js's MOST_PASSES).
    return { ...base, ...kickOff(challengerId, opponentId), score: { [challengerId]: 0, [opponentId]: 0 }, lastShot: null, shots: 0, passes: 0 }
  }
  if (kind === 'tanks') {
    // The ground from a seed (kept, so the app can tell dug ground from untouched); the challenger on the left.
    const seed = Math.floor(Math.random() * 2147483646) + 1
    return {
      ...base,
      seed,
      terrain: tanks.makeTerrain(seed),
      tanks: { [challengerId]: { x: 0.3, hp: tanks.HP }, [opponentId]: { x: tanks.W - 0.3, hp: tanks.HP } },
      wind: newWind(),
      lastShot: null,
      shots: 0,
    }
  }
  if (kind === 'backgammon') return newBackgammon(base, challengerId, opponentId)
  if (kind === 'chess') {
    // The challenger plays white. `seen` counts each position since the last pawn move or capture (none before
    // one can come back), for the draw by three times the same; `ending` says how it ended.
    const pos = chess.start()
    return { ...base, pos, lastMove: null, moves: 0, check: false, seen: { [positionMark(pos)]: 1 }, ending: null }
  }
  if (kind === 'checkers') {
    // The challenger plays from the bottom and moves first. `quiet` counts the turns in a row with no piece taken
    // and no man moved (kings going to and fro), for the draw.
    return { ...base, board: ck.start(), lastMove: null, moves: 0, quiet: 0, ending: null }
  }
  if (kind === 'siege') {
    // The slingshot battle (2026-11-29), played live as the tower battle is (siegeLive.js): only whether it has begun
    // and who won are kept here, with the field drawn for it (its hills, shared/siege.js).
    return { ...base, turnUserId: null, begun: false, field: siege.makeField(Math.floor(Math.random() * 2147483646) + 1) }
  }
  if (kind === 'battle') {
    // Played live, both at once (battleLive.js): only whether it has begun and who won are kept here.
    return { ...base, turnUserId: null, begun: false }
  }
  if (kind === 'pool') {
    // The challenger breaks. `groups` is each player's balls once the table is open no more (solids or stripes).
    return { ...base, balls: pool.rack(), groups: { [challengerId]: null, [opponentId]: null }, lastShot: null, shots: 0 }
  }
  throw new Error(`unknown game ${kind}`)
}

/** Whether the game is waiting for this person's move: the "your turn" mark. */
export function awaitsMove(game, userId) {
  if (game?.status !== 'active') return false
  if (kindOf(game) === 'rps') return !game.chosen.includes(userId)
  // Sumo has no turns: the one invited is awaited until the first round has been played.
  if (kindOf(game) === 'sumo') return userId === game.opponentId && game.rounds.length === 0
  // Nor have the tower battle and the slingshot battle: the one invited is awaited until it has begun.
  if (kindOf(game) === 'battle' || kindOf(game) === 'siege') return userId === game.opponentId && !game.begun
  return game.turnUserId === userId
}

/**
 * One move by `userId`. Returns an error message for a move that is not allowed, else null (the game is
 * changed in place). `hidden` is the conversation's store of rock-paper-scissors choices not shown yet.
 */
export function applyMove(game, userId, body, hidden) {
  if (game.status !== 'active') return 'بازی تمام شده است'
  const kind = kindOf(game)
  // Sumo is played over the live socket (sumoLive.js), never one move at a time.
  if (kind === 'sumo' || kind === 'battle' || kind === 'siege') return 'این بازی زنده است؛ از صفحهٔ بازی بازی کن'

  if (kind === 'connect4') {
    if (game.turnUserId !== userId) return 'نوبت تو نیست'
    const col = Number(body?.column)
    if (!Number.isInteger(col) || col < 0 || col >= C4_COLUMNS) return 'ستون معتبر نیست'
    let row = C4_ROWS - 1
    while (row >= 0 && game.board[c4Index(row, col)]) row -= 1
    if (row < 0) return 'این ستون پر است'
    game.board[c4Index(row, col)] = userId
    game.lastMove = { row, col, userId }
    if (c4Wins(game.board, row, col)) finish(game, userId)
    else if (game.board.every(Boolean)) finish(game, 'draw')
    else game.turnUserId = other(game, userId)
    return null
  }

  if (kind === 'rps') {
    const choice = String(body?.choice ?? '')
    if (!RPS_CHOICES.includes(choice)) return 'سنگ، کاغذ یا قیچی را انتخاب کن'
    if (game.chosen.includes(userId)) return 'انتخابت را کرده‌ای؛ منتظر حریف باش'
    const picks = (hidden[game.id] ??= {})
    picks[userId] = choice
    game.chosen.push(userId)
    if (game.chosen.length < 2) return null
    // Both chose: the round shows, and the choices leave the hidden store.
    const a = game.challengerId
    const b = game.opponentId
    const round = { picks: { [a]: picks[a], [b]: picks[b] }, winner: 'draw' }
    if (BEATS[picks[a]] === picks[b]) round.winner = a
    else if (BEATS[picks[b]] === picks[a]) round.winner = b
    if (round.winner !== 'draw') game.score[round.winner] += 1
    game.rounds.push(round)
    game.chosen = []
    delete hidden[game.id]
    if (round.winner !== 'draw' && game.score[round.winner] >= RPS_WINS_NEEDED) finish(game, round.winner)
    return null
  }

  if (kind === 'dots') {
    if (game.turnUserId !== userId) return 'نوبت تو نیست'
    const line = Number(body?.line)
    if (!Number.isInteger(line) || line < 0 || line >= DOTS_LINES) return 'خط معتبر نیست'
    if (game.lines[line]) return 'این خط کشیده شده'
    game.lines[line] = userId
    let closed = 0
    for (const [row, col] of boxesOfLine(line)) {
      if (boxLines(row, col).every((l) => game.lines[l])) {
        game.boxes[row * DOTS_BOXES + col] = userId
        closed += 1
      }
    }
    if (game.lines.every(Boolean)) {
      const mine = game.boxes.filter((o) => o === game.challengerId).length
      const theirs = game.boxes.length - mine
      finish(game, mine === theirs ? 'draw' : mine > theirs ? game.challengerId : game.opponentId)
    } else if (!closed) {
      game.turnUserId = other(game, userId)
    }
    return null
  }

  if (kind === 'soccer') return soccerShot(game, userId, body)
  if (kind === 'pool') return poolShot(game, userId, body)
  if (kind === 'tanks') return tankTurn(game, userId, body)
  if (kind === 'backgammon') return backgammonTurn(game, userId, body)
  if (kind === 'chess') return chessMove(game, userId, body)
  if (kind === 'checkers') return checkersTurn(game, userId, body)

  return 'بازی پیدا نشد'
}

// —— Chess (product owner, 2026-11-29): the rules are shared with the app (shared/chess.js). ——

/** A position in a few letters, the same for the same position (shared/chess.js's `key`), to count how often it came. */
const positionMark = (pos) => createHash('sha1').update(chess.key(pos)).digest('base64url').slice(0, 10)

/**
 * Chess: `userId` moves the piece on `body.from` to `body.to` (squares 0 to 63, shared/chess.js; `body.promo` the
 * piece a pawn reaching the last rank becomes, a queen if not said), or gives the game up with `{ resign: true }`
 * (at any time, their move or not). A move must be one the rules allow. Mate ends the game for the one who gave
 * it; stalemate, the same position a third time, fifty moves each with no pawn moved and nothing taken, and
 * nobody left with enough to mate, are draws.
 */
function chessMove(game, userId, body) {
  if (body?.resign === true) return resign(game, userId)
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const from = Number(body?.from)
  const to = Number(body?.to)
  const promo = typeof body?.promo === 'string' ? body.promo : undefined
  if (!Number.isInteger(from) || !Number.isInteger(to)) return 'حرکت معتبر نیست'
  const move = chess.find(chess.moves(game.pos), from, to, promo)
  if (!move) return chess.inCheck(game.pos) ? 'شاهت کیش است؛ این حرکت مجاز نیست' : 'این حرکت در قانون شطرنج مجاز نیست'
  const piece = game.pos.board[from]
  const captured = chess.taken(game.pos, move)
  game.pos = chess.apply(game.pos, move)
  game.moves += 1
  game.lastMove = { by: userId, from, to, piece, taken: captured, promo: move.promo ?? null, castle: move.castle ?? null, enPassant: !!move.enPassant, n: game.moves }
  // A pawn moved or something was taken: no earlier position can come again.
  if (game.pos.half === 0) game.seen = {}
  const mark = positionMark(game.pos)
  game.seen[mark] = (game.seen[mark] || 0) + 1
  const standing = chess.standing(game.pos)
  game.check = standing === 'check' || standing === 'checkmate'
  if (standing === 'checkmate') end(game, userId, 'checkmate')
  else if (standing === 'stalemate' || standing === 'fifty' || standing === 'material') end(game, 'draw', standing)
  else if (game.seen[mark] >= 3) end(game, 'draw', 'repetition')
  else game.turnUserId = other(game, userId)
  return null
}

// —— Checkers (product owner, 2026-11-29): the rules are shared with the app (shared/checkers.js). ——

/** Turns in a row, by both, with no piece taken and no man moved, after which checkers is a draw (forty each). */
export const CHECKERS_QUIET_TURNS = 80

/**
 * Checkers: `userId` moves the piece on `body.from` along `body.path` (each square it lands on: one for a plain
 * move, more for jumps in a row), or gives the game up with `{ resign: true }`. The turn must be one the rules
 * allow: a jump when there is one, and a run of jumps played to its end. Whoever is left with no piece or no move
 * has lost.
 */
function checkersTurn(game, userId, body) {
  if (body?.resign === true) return resign(game, userId)
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const side = userId === game.challengerId ? 'c' : 'o'
  const from = Number(body?.from)
  const path = Array.isArray(body?.path) ? body.path.map(Number) : null
  if (!Number.isInteger(from) || !path || !path.length || path.length > 12 || !path.every(Number.isInteger)) return 'حرکت معتبر نیست'
  const allowed = ck.turns(game.board, side)
  const turn = ck.find(allowed, from, path)
  if (!turn) return allowed[0]?.taken.length ? 'باید مهرهٔ حریف را بزنی (و تا آخر بپری)' : 'این حرکت در قانون چکرز مجاز نیست'
  const piece = game.board[from]
  const crowned = ck.crowns(game.board, turn)
  game.board = ck.apply(game.board, turn)
  game.moves += 1
  game.quiet = turn.taken.length || !ck.isKing(piece) ? 0 : game.quiet + 1
  game.lastMove = { by: userId, from, path: turn.path, taken: turn.taken, piece, crowned, n: game.moves }
  const opponent = other(game, userId)
  const theirs = ck.otherSide(side)
  if (!ck.count(game.board, theirs).pieces) end(game, userId, 'pieces')
  else if (!ck.turns(game.board, theirs).length) end(game, userId, 'blocked')
  else if (game.quiet >= CHECKERS_QUIET_TURNS) end(game, 'draw', 'quiet')
  else game.turnUserId = opponent
  return null
}

/**
 * `userId` gives the game up: the other has won. Before both have made a move there is no game to have won (and
 * no XP to hand over for nothing): it is called off, a draw.
 */
function resign(game, userId) {
  if (userId !== game.challengerId && userId !== game.opponentId) return 'بازی تو نیست'
  if (game.moves < 2) end(game, 'draw', 'called-off')
  else end(game, other(game, userId), 'resign')
  return null
}

/** The game over, with how it ended. */
function end(game, winner, ending) {
  game.ending = ending
  finish(game, winner)
}

/**
 * Football: `userId` flicks their piece `body.piece` (0 to 4) at speed `body.x`, `body.y` (pitch units a second,
 * no harder than the hardest shot). The shot is played out to its end (shared/soccer.js); a goal counts for whoever
 * attacks that goal, and the side that let it in kicks off from the usual places; a pass (the ball on to another of
 * their own pieces, product owner 2026-11-29) lets them shoot again, up to MOST_PASSES in a row; otherwise the turn
 * passes.
 */
function soccerShot(game, userId, body) {
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const piece = Number(body?.piece)
  const x = Number(body?.x)
  const y = Number(body?.y)
  if (!Number.isInteger(piece) || piece < 0 || piece >= PIECES) return 'مهرهٔ معتبر نیست'
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'ضربهٔ معتبر نیست'
  const shot = clampShot(x, y)
  if (Math.hypot(shot.x, shot.y) < LEAST_SHOT) return 'ضربه خیلی آرام بود'
  const start = { pieces: game.pieces, ball: game.ball }
  const index = (userId === game.challengerId ? 0 : PIECES) + piece
  const { end, goal, steps, pass, receiver } = playShot(start, game.challengerId, game.opponentId, index, shot)
  // The challenger attacks the top goal.
  const scorer = goal === 'top' ? game.challengerId : goal === 'bottom' ? game.opponentId : null
  // A pass keeps the turn, while fewer than MOST_PASSES have been made in a row.
  const keeps = !scorer && pass && (game.passes || 0) < MOST_PASSES
  game.passes = keeps ? (game.passes || 0) + 1 : 0
  game.shots = (game.shots || 0) + 1
  // The pass kept the turn: the ball is set at the receiver's feet on the side facing the goal it attacks, ready
  // for its shot. `end` stays where the physics left everything, which is what the phones play out to.
  const placed = keeps && receiver !== null ? placeForShot(end, game.challengerId, game.opponentId, receiver) : null
  game.lastShot = { by: userId, piece: index, shot, start, end, goal: scorer, steps, n: game.shots, pass: keeps, passes: game.passes, placed }
  if (!scorer) {
    game.pieces = end.pieces
    game.ball = placed ?? end.ball
    game.turnUserId = keeps ? userId : other(game, userId)
    return null
  }
  game.score[scorer] += 1
  if (game.score[scorer] >= GOALS_TO_WIN) {
    game.pieces = end.pieces
    game.ball = end.ball
    finish(game, scorer)
    return null
  }
  const fresh = kickOff(game.challengerId, game.opponentId)
  game.pieces = fresh.pieces
  game.ball = fresh.ball
  game.turnUserId = other(game, scorer)
  return null
}

/** How many of `group`'s balls are still on the table. */
const poolLeft = (balls, group) => balls.filter((b) => pool.groupOf(b.n) === group).length

/**
 * Billiards (eight-ball, kept simple): `userId` strikes the cue ball at speed `body.x`, `body.y`. The shot is played
 * out (shared/pool.js), then:
 *  - a foul (the cue ball down, nothing touched, or first touching a ball not yours: the other side's, or the 8
 *    before yours are all down) passes the turn; a cue ball that went down is put back on the head spot;
 *  - the first balls down on an open table (no foul) make them that player's group, and the other's the other;
 *  - the 8 down wins once your group is cleared and there was no foul, and loses otherwise; on the break it is put
 *    back on the foot spot;
 *  - getting one of your own balls down (any ball, on an open table), without a foul, keeps the turn.
 */
function poolShot(game, userId, body) {
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const x = Number(body?.x)
  const y = Number(body?.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'ضربهٔ معتبر نیست'
  const shot = pool.clampShot(x, y)
  if (Math.hypot(shot.x, shot.y) < pool.LEAST_SHOT) return 'ضربه خیلی آرام بود'
  const start = game.balls
  const { end, dropped, firstHit, steps } = pool.playShot(start, shot)
  const opponent = other(game, userId)
  const mine = game.groups[userId]
  const theirs = mine === 'solids' ? 'stripes' : mine === 'stripes' ? 'solids' : null
  const breaking = !game.shots
  // My group was cleared before this shot: the 8 is mine to play.
  const onTheBlack = mine !== null && poolLeft(start, mine) === 0

  let foul = null
  if (dropped.includes(0)) foul = 'scratch'
  else if (firstHit === null) foul = 'nothing'
  else if (!breaking && mine && pool.groupOf(firstHit) === theirs) foul = 'wrong'
  else if (!breaking && firstHit === 8 && !onTheBlack) foul = 'black-first'

  game.shots = (game.shots || 0) + 1
  game.lastShot = { by: userId, shot, start, end, dropped, firstHit, foul, steps, n: game.shots }
  let balls = end

  // The 8 went down: on the break it comes back; otherwise the game is over, one way or the other.
  if (dropped.includes(8)) {
    if (breaking) {
      balls = [...balls, { n: 8, ...pool.freeSpot(balls, pool.FOOT_SPOT) }]
    } else {
      game.balls = balls
      finish(game, onTheBlack && !foul ? userId : opponent)
      return null
    }
  }
  // The cue ball comes back to the head spot.
  if (!balls.some((b) => b.n === 0)) balls = [{ n: 0, ...pool.freeSpot(balls, pool.HEAD_SPOT) }, ...balls]
  game.balls = balls

  const potted = dropped.filter((n) => n !== 0 && n !== 8)
  // An open table: the first ball down without a foul decides the groups.
  if (!mine && !breaking && !foul && potted.length) {
    const group = pool.groupOf(potted[0])
    game.groups[userId] = group
    game.groups[opponent] = group === 'solids' ? 'stripes' : 'solids'
  }
  const myGroup = game.groups[userId]
  const keepsTurn = !foul && potted.some((n) => !myGroup || pool.groupOf(n) === myGroup)
  game.turnUserId = keepsTurn ? userId : opponent
  return null
}

/** A new wind for the next turn: either way, up to MOST_WIND, often gentle. */
function newWind() {
  const strength = Math.random() ** 1.5 * tanks.MOST_WIND
  return Math.round((Math.random() < 0.5 ? -strength : strength) * 1000) / 1000
}

/**
 * Tanks: `userId`'s turn: drive `body.drive` (no further than FUEL either way), then fire at `body.angle` degrees
 * (0 to the right, 90 straight up) and `body.power` (0.15 to 1). The shell flies with the wind (shared/tanks.js);
 * where it strikes it digs a crater, and each tank its burst reaches takes a hit; three hits and a tank is gone.
 * The turn is kept (`lastShot`: the drive, the shell's path, the ground before) so both phones can play it back.
 */
function tankTurn(game, userId, body) {
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const drive = Number(body?.drive ?? 0)
  const angle = Number(body?.angle)
  const power = Number(body?.power)
  if (![drive, angle, power].every(Number.isFinite)) return 'شلیک معتبر نیست'
  const clampedAngle = Math.max(0, Math.min(180, angle))
  const clampedPower = Math.max(0.15, Math.min(1, power))
  const opponent = other(game, userId)
  const me = game.tanks[userId]
  const from = me.x
  me.x = tanks.driveTo(from, drive, game.tanks[opponent].x)
  const before = game.terrain
  const list = Object.entries(game.tanks).map(([id, t]) => ({ id, x: t.x, hp: t.hp }))
  const start = tanks.muzzle(before, me.x, clampedAngle)
  const v = tanks.launch(clampedAngle, clampedPower)
  const flight = tanks.flyShell(before, list, userId, start, v, game.wind)
  let hits = []
  if (flight.impact) {
    hits = tanks.reached(before, list, flight.impact, flight.tank)
    game.terrain = tanks.dig(before, flight.impact.x, flight.impact.y)
    for (const id of hits) game.tanks[id].hp = Math.max(0, game.tanks[id].hp - 1)
  }
  game.shots = (game.shots || 0) + 1
  game.lastShot = {
    by: userId,
    from,
    x: me.x,
    angle: clampedAngle,
    power: clampedPower,
    wind: game.wind,
    before,
    path: flight.path,
    impact: flight.impact,
    direct: flight.tank,
    hits,
    n: game.shots,
  }
  game.wind = newWind()
  const mineGone = game.tanks[userId].hp <= 0
  const theirsGone = game.tanks[opponent].hp <= 0
  if (mineGone || theirsGone) finish(game, mineGone && theirsGone ? 'draw' : theirsGone ? userId : opponent)
  else game.turnUserId = opponent
  return null
}

function finish(game, winner) {
  game.status = 'finished'
  game.winner = winner
  game.turnUserId = null
}

// —— Backgammon (product owner, 2026-11-25): the rules are shared with the app (shared/backgammon.js); the dice are
// thrown here, so neither phone can choose them. ——

/** One die, fairly. */
const die = () => randomInt(1, 7)

/** The side (shared/backgammon.js) `userId` plays: the challenger 'c', the other 'o'. */
const sideOf = (game, userId) => (userId === game.challengerId ? 'c' : 'o')

/**
 * A fresh game. As at a real board, each throws one die to begin and the higher starts, playing those two dice
 * (thrown again on a tie). `dice` is the throw the player whose turn it is has to play (null until they throw);
 * `lastRoll` and `lastTurn` (the moves, with the board before them) are what both phones play back; `rolls` and
 * `turns` count them, so each new one is told from the last.
 */
function newBackgammon(base, challengerId, opponentId) {
  let c = die()
  let o = die()
  while (c === o) {
    c = die()
    o = die()
  }
  const starter = c > o ? challengerId : opponentId
  const dice = c > o ? [c, o] : [o, c]
  return {
    ...base,
    turnUserId: starter,
    board: bg.start(),
    dice,
    opening: { [challengerId]: c, [opponentId]: o },
    rolls: 1,
    turns: 0,
    lastRoll: { by: starter, dice, n: 1, opening: true, passed: false },
    lastTurn: null,
    winKind: null,
  }
}

/**
 * Backgammon: `userId`'s turn. `{ roll: true }` throws the dice (a throw with no move at all passes the turn at
 * once); `{ moves: [{ from, to, die }, …] }` plays the throw, and must be one of the turns the rules allow.
 */
function backgammonTurn(game, userId, body) {
  if (game.turnUserId !== userId) return 'نوبت تو نیست'
  const side = sideOf(game, userId)
  if (body?.roll === true) {
    if (game.dice) return 'تاس‌ها را ریخته‌ای'
    const dice = [die(), die()]
    game.rolls += 1
    const allowed = bg.turns(game.board, side, dice)
    const passed = allowed[0].length === 0
    game.lastRoll = { by: userId, dice, n: game.rolls, opening: false, passed }
    if (passed) {
      game.turns += 1
      game.lastTurn = { by: userId, dice, moves: [], before: game.board, n: game.turns }
      game.turnUserId = other(game, userId)
    } else {
      game.dice = dice
    }
    return null
  }
  if (!game.dice) return 'اول تاس بریز'
  const sent = body?.moves
  if (!Array.isArray(sent) || sent.length > 4) return 'حرکت معتبر نیست'
  const moves = []
  for (const m of sent) {
    const from = m?.from === 'bar' ? 'bar' : Number(m?.from)
    const to = m?.to === 'off' ? 'off' : Number(m?.to)
    const d = Number(m?.die)
    if ((from !== 'bar' && !Number.isInteger(from)) || (to !== 'off' && !Number.isInteger(to)) || !Number.isInteger(d)) return 'حرکت معتبر نیست'
    moves.push({ from, to, die: d })
  }
  const allowed = bg.turns(game.board, side, game.dice)
  const played = allowed.find((t) => t.length === moves.length && t.every((m, i) => m.from === moves[i].from && m.to === moves[i].to && m.die === moves[i].die))
  if (!played) return 'این حرکت در قانون تخته مجاز نیست'
  const before = game.board
  game.board = played.reduce((pos, m) => bg.apply(pos, side, m), before)
  game.turns += 1
  game.lastTurn = { by: userId, dice: game.dice, moves: played, before, n: game.turns }
  game.dice = null
  if (game.board.off[side] === bg.CHECKERS) {
    game.winKind = bg.winKind(game.board, side)
    finish(game, userId)
  } else {
    game.turnUserId = other(game, userId)
  }
  return null
}
