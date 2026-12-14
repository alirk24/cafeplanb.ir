import { botInput, cleanTilt, newRound, stepRound } from './sumo.js'

/**
 * Sumo played live (product owner, 2026-11-25): the server runs each match and both phones only draw it. Over the
 * app's socket, a phone sends `{ type: 'sumo', gameId, ready, tilt: { x, y }, dash, leave }`, about twenty times
 * a second while its player is in the match (each frame says `ready` again, so a match paused by a network
 * drop starts again by itself once both are back); the server sends both players `{ type: 'sumo', gameId, phase, … }` after each
 * tick (see `frameOf`).
 *
 * A match goes: waiting (until both have tapped "ready" and are still sending), a countdown, the round, a short
 * pause showing who won it, and the next round's countdown, until someone has won two (sumo.js `recordRound`,
 * saved by the caller's `onRoundOver`). A player who stops sending for a few seconds (the app closed, the board
 * put away, the network gone) pauses the match: the round being played is dropped, and it starts again when both
 * are ready. Nobody wins by the other leaving.
 *
 * Only what decides the game is kept in the database (each round's winner); positions live here, in memory.
 */

/** How often the server moves every match on and tells the players, and in how many small steps. */
export const TICK_MS = 50
const SUBSTEPS = 3
const COUNTDOWN_MS = 3000
const ROUND_OVER_MS = 2500
/** A player not heard from for this long is taken to have left (a phone sends about every 50 ms). */
const QUIET_MS = 3000
/** A match where nobody has said anything for this long is forgotten (the game itself stays as it is). */
const FORGET_MS = 60_000
/** A phone's frames closer together than this are dropped, so one cannot flood the server. */
const MIN_FRAME_GAP_MS = 15

/**
 * The live matches. `send(userId, event)` reaches a member's open sockets; `loadGame(gameId, userId)` finds the
 * game for a member of it, still being played: `{ players: [a, b], score, botId, botLevel }`, or null;
 * `onRoundOver(gameId, winner)` saves a round's result and returns `{ score, finished, winner }`.
 */
export function createSumoLive({ send, loadGame, onRoundOver, now = () => Date.now(), rand = Math.random, autoTick = true }) {
  const matches = new Map()
  const lastFrameAt = new Map()
  let timer = null

  const humans = (match) => match.players.filter((id) => id !== match.botId)

  function frameOf(match) {
    const round = match.round
    return {
      type: 'sumo',
      gameId: match.gameId,
      phase: match.phase,
      // Whole seconds left in the countdown (3, 2, 1), while counting down.
      countdown: match.phase === 'countdown' ? Math.max(1, Math.ceil((match.phaseUntil - now()) / 1000)) : 0,
      ready: [...match.ready],
      score: match.score,
      roundWinner: match.roundWinner,
      winner: match.winner,
      round: round && {
        time: round.time,
        arena: round.arena,
        wind: round.wind,
        players: Object.fromEntries(
          Object.entries(round.players).map(([id, p]) => [id, { x: p.x, y: p.y, vx: p.vx, vy: p.vy, cooldown: p.cooldown }]),
        ),
      },
    }
  }

  function tell(match) {
    const frame = frameOf(match)
    for (const id of humans(match)) send(id, frame)
  }

  function startTimer() {
    // Tests move the matches on themselves (`tick`), on a clock of their own.
    if (timer || !autoTick) return
    timer = setInterval(tick, TICK_MS)
    timer.unref?.()
  }

  function begin(match, phase, ms) {
    match.phase = phase
    match.phaseUntil = now() + ms
  }

  /** A phone's frame. Anything not from a player of a game being played is ignored. */
  function handleFrame(userId, frame) {
    const gameId = typeof frame?.gameId === 'string' ? frame.gameId : ''
    if (!gameId || gameId.length > 64) return
    const at = now()
    const key = `${userId}:${gameId}`
    if (at - (lastFrameAt.get(key) || 0) < MIN_FRAME_GAP_MS && !frame.dash && !frame.leave) return
    lastFrameAt.set(key, at)
    let match = matches.get(gameId)
    if (!match) {
      // Only "ready" opens a match, and only for a member of a game still being played.
      if (!frame.ready) return
      const game = loadGame(gameId, userId)
      if (!game) return
      match = {
        gameId,
        players: game.players,
        botId: game.botId || null,
        botLevel: game.botLevel || 'medium',
        score: game.score,
        ready: new Set(),
        heardAt: {},
        inputs: {},
        phase: 'waiting',
        phaseUntil: 0,
        round: null,
        roundWinner: null,
        winner: null,
      }
      matches.set(gameId, match)
      startTimer()
    }
    if (!match.players.includes(userId) || userId === match.botId) return
    match.heardAt[userId] = at
    if (frame.leave) {
      match.ready.delete(userId)
      pause(match)
      tell(match)
      return
    }
    if (frame.ready) {
      match.ready.add(userId)
      if (match.botId) match.ready.add(match.botId)
    }
    if (frame.tilt) match.inputs[userId] = { ...cleanTilt(frame.tilt), dash: match.inputs[userId]?.dash || false }
    // A dash waits for the next step, so one tapped between two frames is not lost.
    if (frame.dash === true) match.inputs[userId] = { ...(match.inputs[userId] || { x: 0, y: 0 }), dash: true }
  }

  /** Back to waiting: the round being played (if any) is dropped. */
  function pause(match) {
    if (match.phase === 'finished') return
    match.phase = 'waiting'
    match.round = null
    match.roundWinner = null
  }

  function newRoundOf(match) {
    match.round = newRound(match.players[0], match.players[1])
    match.roundWinner = null
    match.inputs = {}
    begin(match, 'countdown', COUNTDOWN_MS)
  }

  function tickMatch(match) {
    const at = now()
    // A player gone quiet has left for now: not ready, and the match waits.
    for (const id of humans(match)) {
      if (at - (match.heardAt[id] || 0) > QUIET_MS && match.ready.has(id)) {
        match.ready.delete(id)
        pause(match)
      }
    }
    if (match.phase === 'waiting' && match.players.every((id) => match.ready.has(id))) newRoundOf(match)
    else if (match.phase === 'countdown' && at >= match.phaseUntil) begin(match, 'playing', 0)
    else if (match.phase === 'roundOver' && at >= match.phaseUntil) newRoundOf(match)
    else if (match.phase === 'playing') {
      const dt = TICK_MS / 1000 / SUBSTEPS
      for (let i = 0; i < SUBSTEPS && !match.round.over; i += 1) {
        const inputs = { ...match.inputs }
        if (match.botId) inputs[match.botId] = botInput(match.round, match.botId, match.botLevel, rand)
        stepRound(match.round, inputs, dt, rand)
        // A dash is used once.
        for (const id of Object.keys(match.inputs)) match.inputs[id] = { ...match.inputs[id], dash: false }
      }
      if (match.round.over) {
        match.roundWinner = match.round.winner
        if (match.round.winner !== 'draw') {
          const result = onRoundOver(match.gameId, match.round.winner)
          if (result) {
            match.score = result.score
            if (result.finished) match.winner = result.winner
          }
        }
        begin(match, match.winner ? 'finished' : 'roundOver', ROUND_OVER_MS)
      }
    }
    tell(match)
    const lastHeard = Math.max(0, ...humans(match).map((id) => match.heardAt[id] || 0))
    if (match.phase === 'finished' || at - lastHeard > FORGET_MS) {
      matches.delete(match.gameId)
      for (const id of match.players) lastFrameAt.delete(`${id}:${match.gameId}`)
    }
  }

  function tick() {
    for (const match of [...matches.values()]) tickMatch(match)
    if (!matches.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }

  return { handleFrame, tick, matches, stop: () => timer && clearInterval(timer) }
}
