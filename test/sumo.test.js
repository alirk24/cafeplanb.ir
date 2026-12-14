// Sumo, the live two-player game (product owner, 2026-11-25): the physics (server/sumo.js), the computer, the
// rounds kept on the game, and the live match the server runs (server/sumoLive.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROUND_WINS_NEEDED, arenaRadius, botInput, newRound, recordRound, stepRound } from '../server/sumo.js'
import { TICK_MS, createSumoLive } from '../server/sumoLive.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'

const DT = 1 / 60
const calm = () => 0.5
/** The same "random" numbers each run, so a test cannot pass one time and fail the next. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

test('standing still, before any wind, nobody moves', () => {
  const r = newRound('a', 'b')
  for (let i = 0; i < 120; i += 1) stepRound(r, {}, DT, calm)
  assert.equal(r.over, false)
  assert.deepEqual([r.players.a.x, r.players.b.x], [-0.45, 0.45])
})

test('a dash into a player near the edge throws them off; the one who dashed wins', () => {
  const r = newRound('a', 'b')
  r.players.a.x = 0.2
  r.players.b.x = 0.55
  stepRound(r, { a: { x: 1, y: 0, dash: true } }, DT, calm)
  for (let i = 0; i < 180 && !r.over; i += 1) stepRound(r, {}, DT, calm)
  assert.equal(r.winner, 'a')
})

test('a dash waits for its cooldown', () => {
  const r = newRound('a', 'b')
  stepRound(r, { a: { x: 0, y: 1, dash: true } }, DT, calm)
  const after = r.players.a.vy
  stepRound(r, { a: { x: 0, y: 1, dash: true } }, DT, calm)
  assert.ok(r.players.a.vy < after + 0.1, 'a second dash went at once')
})

test('a bump pushes the two apart, the one hit away from the one who hit', () => {
  const r = newRound('a', 'b')
  r.players.a.x = -0.2
  r.players.b.x = 0.1
  r.players.a.vx = 1
  stepRound(r, {}, DT, calm)
  stepRound(r, {}, DT, calm)
  assert.ok(r.players.b.vx > 0.5, `b moves at ${r.players.b.vx}`)
  assert.ok(r.players.b.x - r.players.a.x >= 0.28 - 1e-9)
})

test('the platform shrinks, and the wind alone ends a round with nobody playing', () => {
  assert.ok(arenaRadius(0) > arenaRadius(20) && arenaRadius(60) === arenaRadius(200))
  const r = newRound('a', 'b')
  const rand = seeded(7)
  while (!r.over && r.time < 120) stepRound(r, {}, DT, rand)
  assert.equal(r.over, true)
})

test('the computer: every level beats someone who stands still; hard beats easy far more often than not', () => {
  const play = (a, b, seed) => {
    const rand = seeded(seed)
    const r = newRound('a', 'b')
    while (!r.over && r.time < 120) {
      stepRound(r, { a: a ? botInput(r, 'a', a, rand) : {}, b: b ? botInput(r, 'b', b, rand) : {} }, DT, rand)
    }
    return r.winner
  }
  for (const level of ['easy', 'medium', 'hard']) assert.equal(play(level, null, 11), 'a', level)
  let hardWins = 0
  for (let i = 1; i <= 30; i += 1) if (play('hard', 'easy', i * 7919) === 'a') hardWins += 1
  assert.ok(hardWins >= 24, `hard won ${hardWins} of 30`)
})

test('the game: best of three; a draw counts for nobody; no moves one at a time; the invited one is awaited', () => {
  const g = newGame('sumo', 'g', 'a', 'b')
  assert.deepEqual([g.turnUserId, g.score], [null, { a: 0, b: 0 }])
  assert.equal(awaitsMove(g, 'b'), true)
  assert.equal(awaitsMove(g, 'a'), false)
  assert.ok(applyMove(g, 'a', {}, {}))
  recordRound(g, 'draw')
  recordRound(g, 'b')
  assert.equal(awaitsMove(g, 'b'), false)
  recordRound(g, 'a')
  assert.equal(g.status, 'active')
  recordRound(g, 'a')
  assert.deepEqual([g.status, g.winner, g.score.a, g.rounds.length], ['finished', 'a', ROUND_WINS_NEEDED, 4])
  recordRound(g, 'b')
  assert.equal(g.rounds.length, 4)
})

/** A live match on a clock of its own, moved on by hand; what each player was sent is kept. */
function liveMatch({ bot = false, gameScore = { a: 0, b: 0 } } = {}) {
  let clock = 1_000_000
  const sent = { a: [], b: [] }
  const saved = []
  const game = newGame('sumo', 'g1', 'a', bot ? 'bot' : 'b')
  game.score = { ...gameScore, ...(bot ? { bot: 0 } : {}) }
  const live = createSumoLive({
    autoTick: false,
    now: () => clock,
    rand: seeded(3),
    send: (id, frame) => sent[id]?.push(frame),
    loadGame: (gameId, userId) =>
      gameId === 'g1' && [game.challengerId, game.opponentId].includes(userId) && game.status === 'active'
        ? { players: [game.challengerId, game.opponentId], score: { ...game.score }, botId: bot ? 'bot' : null, botLevel: 'hard' }
        : null,
    onRoundOver: (gameId, winner) => {
      saved.push(winner)
      recordRound(game, winner)
      return { score: { ...game.score }, finished: game.status === 'finished', winner: game.winner }
    },
  })
  const run = (ms, each = () => {}) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      clock += TICK_MS
      each()
      live.tick()
    }
  }
  return { live, sent, saved, game, run, last: (id) => sent[id].at(-1) }
}

test('live: nothing starts for someone not in the game, or before both are ready', () => {
  const m = liveMatch()
  m.live.handleFrame('stranger', { gameId: 'g1', ready: true })
  m.live.handleFrame('a', { gameId: 'nope', ready: true })
  assert.equal(m.live.matches.size, 0)
  m.live.handleFrame('a', { gameId: 'g1', ready: true })
  m.run(200, () => m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } }))
  assert.equal(m.last('a').phase, 'waiting')
  assert.deepEqual(m.last('a').ready, ['a'])
  assert.equal(m.sent.b.length, 4, 'b is told too')
})

test('live: both ready → a countdown, then the round; going over the edge ends it and saves who won', () => {
  const m = liveMatch()
  const both = (tiltA) => {
    m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: tiltA })
    m.live.handleFrame('b', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } })
  }
  both({ x: 0, y: 0 })
  m.run(TICK_MS, () => both({ x: 0, y: 0 }))
  assert.equal(m.last('a').phase, 'countdown')
  assert.equal(m.last('a').countdown, 3)
  m.run(3000, () => both({ x: 0, y: 0 }))
  assert.equal(m.last('b').phase, 'playing')
  // a runs at b and keeps pushing: b goes over the right-hand edge.
  m.run(15_000, () => both(m.saved.length ? { x: 0, y: 0 } : { x: 1, y: 0 }))
  assert.deepEqual(m.saved.slice(0, 1), ['a'])
  // Both still there: the next round follows by itself.
  assert.ok(['roundOver', 'countdown', 'playing'].includes(m.last('a').phase), m.last('a').phase)
})

test('live: a player gone quiet pauses the match, the round dropped; nobody wins by leaving', () => {
  const m = liveMatch()
  const both = () => {
    m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } })
    m.live.handleFrame('b', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } })
  }
  m.run(4000, both)
  assert.equal(m.last('a').phase, 'playing')
  m.run(3500, () => m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } }))
  assert.equal(m.last('a').phase, 'waiting')
  assert.equal(m.last('a').round, null)
  assert.deepEqual(m.saved, [])
  // Back: it starts again by itself, from a countdown.
  m.run(TICK_MS * 2, both)
  assert.equal(m.last('a').phase, 'countdown')
})

test('live: against the computer it is ready at once, plays, and the match is played to its end', () => {
  const m = liveMatch({ bot: true })
  m.run(120_000, () => m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } }))
  assert.equal(m.game.status, 'finished')
  assert.equal(m.game.winner, 'bot')
  assert.equal(m.last('a').phase, 'finished')
  assert.equal(m.live.matches.size, 0)
})

test('live: a dash tapped between two ticks is used once, at the next step', () => {
  const m = liveMatch()
  const both = () => {
    m.live.handleFrame('a', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } })
    m.live.handleFrame('b', { gameId: 'g1', ready: true, tilt: { x: 0, y: 0 } })
  }
  m.run(3200, both)
  assert.equal(m.last('a').phase, 'playing')
  m.live.handleFrame('a', { gameId: 'g1', dash: true })
  m.run(TICK_MS, both)
  const a = m.last('a').round.players.a
  assert.ok(a.cooldown > 1, `cooldown ${a.cooldown}`)
  assert.ok(a.vx > 0.5, 'dashed towards the other')
})
