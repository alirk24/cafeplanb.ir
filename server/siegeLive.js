import { DIR, FLAT_FIELD, RELOAD_SECONDS, STEP, TOWER_REACH, TOWER_X, W, caught, throwFrom } from '../shared/siege.js'

/**
 * The slingshot battle played live (product owner, 2026-11-29; the field, the slingshots and a bomb's flight are in
 * shared/siege.js): the tower battle (battleLive.js) with slingshots in place of rifles, seen from the side. The
 * server runs each match and both phones draw it. Over the app's socket a phone sends `{ type: 'siege', gameId,
 * ready, throw, leave }`: `ready` about twice a second while its player is in the match, and a throw as it is let go,
 * `{ angle, power }`.
 *
 * A throw's flight is worked out here at once (the field is fixed, so where it will land is known), and the bomb
 * bursts when it gets there: the other side's soldiers near it then fall. Both phones are told of the throw as it
 * is made (`{ k: 'throw', by, angle, power }`, which each plays out with the same physics) and of the burst as it
 * happens (`{ k: 'boom', by, x, y, kills }`).
 *
 * The server sends both players `{ type: 'siege', gameId, phase, … }` every tick (see `frameOf`). A match goes:
 * waiting (until both have tapped "ready"), a countdown, the battle, finished. A player not heard from for a few
 * seconds pauses it until both are back. Only the winner is kept in the database (`onFinish`); the battle itself
 * lives here, in memory. The challenger holds the blue tower, the one invited the red. Against the computer, it
 * throws for the other side.
 */

export const TICK_MS = 100
const COUNTDOWN_MS = 3000
const QUIET_MS = 3000
const FORGET_MS = 60_000
const MIN_FRAME_GAP_MS = 80
/** Soldiers: how fast they march (field units a second), how near two foes must be to fight, how long a fight lasts. */
const SPEED = [0.07, 0.09]
const MEET = 0.035
const FIGHT = [1, 2.2]
/** How long a fallen soldier lies on the field before he is gone (seconds). */
const DEAD_KEEP = 3
/**
 * How the computer throws at each level: seconds between throws, how finely it searches its aim, and how far its
 * aim slips (degrees, and of full strength).
 */
const BOT = {
  easy: { every: [3, 4.4], step: 3, angleSlip: 4, powerSlip: 0.05 },
  medium: { every: [2.2, 3.2], step: 2, angleSlip: 2, powerSlip: 0.025 },
  hard: { every: [1.5, 2.2], step: 1, angleSlip: 0.8, powerSlip: 0.01 },
}

const between = (rand, [a, b]) => a + (b - a) * rand()
const keep3 = (v) => Math.round(v * 1000) / 1000

/**
 * The live matches. `send(userId, event)` reaches a member's open sockets; `loadGame(gameId, userId)` finds the
 * game for a member of it, still being played: `{ players: [blue, red], botId, botLevel, field }`, or null;
 * `onBegin(gameId)` notes that a match has begun; `onFinish(gameId, winner)` saves the result.
 */
export function createSiegeLive({ send, loadGame, onBegin = () => {}, onFinish, now = () => Date.now(), rand = Math.random, autoTick = true }) {
  const matches = new Map()
  const lastFrameAt = new Map()
  let timer = null

  const humans = (m) => m.players.filter((id) => id !== m.botId)
  const teamOf = (m, id) => (id === m.players[0] ? 'blue' : 'red')
  const enemyOf = (team) => (team === 'blue' ? 'red' : 'blue')

  function frameOf(m) {
    return {
      type: 'siege',
      gameId: m.gameId,
      phase: m.phase,
      countdown: m.phase === 'countdown' ? Math.max(1, Math.ceil((m.phaseUntil - now()) / 1000)) : 0,
      ready: [...m.ready],
      tick: m.tick,
      time: keep3(m.time),
      // Each soldier: id, side (0 blue, 1 red), where, how fast, what he is doing (0 marching, 1 fighting,
      // 2 fallen), how he fell (1 a bomb), and how long ago.
      soldiers: m.soldiers.map((s) => [
        s.id,
        s.team === 'blue' ? 0 : 1,
        keep3(s.x),
        keep3(s.speed),
        s.dead ? 2 : s.mode === 'fight' ? 1 : 0,
        s.dead?.kind === 'bomb' ? 1 : 0,
        s.dead ? keep3(m.time - s.dead.at) : 0,
      ]),
      events: m.events,
      stats: m.stats,
      winner: m.winner,
    }
  }

  function tell(m) {
    const frame = frameOf(m)
    for (const id of humans(m)) send(id, frame)
    m.events = []
  }

  function startTimer() {
    if (timer || !autoTick) return
    timer = setInterval(tick, TICK_MS)
    timer.unref?.()
  }

  function begin(m, phase, ms) {
    m.phase = phase
    m.phaseUntil = now() + ms
  }

  function newMatch(gameId, game) {
    const [blue, red] = game.players
    return {
      gameId,
      players: game.players,
      botId: game.botId || null,
      botLevel: game.botLevel || 'medium',
      field: game.field || FLAT_FIELD,
      ready: new Set(),
      heardAt: {},
      thrownAt: {},
      phase: 'waiting',
      phaseUntil: 0,
      begun: false,
      tick: 0,
      time: 0,
      soldiers: [],
      bombs: [],
      nextId: 1,
      spawnIn: { blue: 0.4, red: 0.4 },
      events: [],
      stats: { [blue]: { kills: 0, throws: 0 }, [red]: { kills: 0, throws: 0 } },
      botIn: 3,
      winner: null,
    }
  }

  /** A phone's frame. Anything not from a player of a game being played is ignored. */
  function handleFrame(userId, frame) {
    const gameId = typeof frame?.gameId === 'string' ? frame.gameId : ''
    if (!gameId || gameId.length > 64) return
    const at = now()
    const key = `${userId}:${gameId}`
    if (at - (lastFrameAt.get(key) || 0) < MIN_FRAME_GAP_MS && !frame.throw && !frame.leave) return
    lastFrameAt.set(key, at)
    let m = matches.get(gameId)
    if (!m) {
      if (!frame.ready) return
      const game = loadGame(gameId, userId)
      if (!game) return
      m = newMatch(gameId, game)
      matches.set(gameId, m)
      startTimer()
    }
    if (!m.players.includes(userId) || userId === m.botId) return
    m.heardAt[userId] = at
    if (frame.leave) {
      m.ready.delete(userId)
      pause(m)
      tell(m)
      return
    }
    if (frame.ready) {
      m.ready.add(userId)
      if (m.botId) m.ready.add(m.botId)
    }
    if (frame.throw && m.phase === 'playing') throwBomb(m, userId, frame.throw)
  }

  function pause(m) {
    if (m.phase !== 'finished') m.phase = 'waiting'
  }

  /** Kills soldier `s`: by a bomb, or in a fight. */
  function fall(m, s, kind) {
    s.dead = { kind, at: m.time }
    s.mode = 'dead'
  }

  /**
   * A throw by `userId` (no sooner than RELOAD_SECONDS after their last): its flight worked out now, the bomb kept
   * until it lands. Both phones are told, and play it out themselves with the same physics.
   */
  function throwBomb(m, userId, t) {
    if (m.time - (m.thrownAt[userId] ?? -10) < RELOAD_SECONDS - 0.05) return
    const angle = Math.max(0, Math.min(180, Number(t.angle)))
    const power = Math.max(0.15, Math.min(1, Number(t.power)))
    if (!Number.isFinite(angle) || !Number.isFinite(power)) return
    m.thrownAt[userId] = m.time
    const team = teamOf(m, userId)
    const flight = throwFrom(team, angle, power, m.field)
    m.stats[userId].throws += 1
    m.events.push({ k: 'throw', by: userId, angle: keep3(angle), power: keep3(power) })
    if (flight.impact) m.bombs.push({ by: userId, team, impact: flight.impact, at: m.time + flight.steps * STEP })
  }

  /** Bombs that have landed: each bursts, and the other side's soldiers it catches fall. */
  function bursts(m) {
    const landed = m.bombs.filter((b) => b.at <= m.time)
    m.bombs = m.bombs.filter((b) => b.at > m.time)
    for (const b of landed) {
      const standing = m.soldiers.filter((s) => !s.dead)
      const hit = caught(b.impact, standing, enemyOf(b.team), m.field)
      for (const s of hit) fall(m, s, 'bomb')
      m.stats[b.by].kills += hit.length
      m.events.push({ k: 'boom', by: b.by, x: b.impact.x, y: b.impact.y, kills: hit.map((s) => s.id) })
    }
  }

  /**
   * The computer's throw: at the other side's soldier nearest its tower, where he will be when the bomb comes down
   * (it tries the throws a player would, with the same physics), its aim then slipping by its level.
   */
  function botThrows(m, dt) {
    m.botIn -= dt
    if (m.botIn > 0) return
    const style = BOT[m.botLevel] ?? BOT.medium
    m.botIn = between(rand, style.every)
    const own = teamOf(m, m.botId)
    const enemy = enemyOf(own)
    const target = m.soldiers.filter((s) => s.team === enemy && !s.dead).sort((a, b) => Math.abs(a.x - TOWER_X[own]) - Math.abs(b.x - TOWER_X[own]))[0]
    if (!target) return
    let best = null
    for (let a = 10; a <= 80; a += style.step) {
      const angle = own === 'blue' ? a : 180 - a
      for (let power = 0.25; power <= 1.0001; power += 0.02 * style.step) {
        const flight = throwFrom(own, angle, power, m.field)
        if (!flight.impact) continue
        const ahead = target.mode === 'walk' ? DIR[enemy] * target.speed * flight.steps * STEP : 0
        const miss = Math.abs(flight.impact.x - (target.x + ahead))
        if (!best || miss < best.miss) best = { angle, power, miss }
      }
    }
    if (!best) return
    throwBomb(m, m.botId, {
      angle: best.angle + (rand() * 2 - 1) * style.angleSlip,
      power: best.power + (rand() * 2 - 1) * style.powerSlip,
    })
  }

  /** One tick of the battle: soldiers come out, march, meet, fight; bombs burst; one reaching the other tower ends it. */
  function battle(m, dt) {
    m.time += dt
    for (const team of ['blue', 'red']) {
      m.spawnIn[team] -= dt
      if (m.spawnIn[team] > 0) continue
      m.soldiers.push({
        id: m.nextId,
        team,
        x: TOWER_X[team] + DIR[team] * 0.05,
        speed: between(rand, SPEED) + Math.min(0.04, m.time * 0.0003),
        mode: 'walk',
        foe: null,
        left: 0,
        dead: null,
      })
      m.nextId += 1
      // Faster as the battle goes on.
      m.spawnIn[team] = Math.max(1.3, 3.6 - m.time * 0.012) + rand() * 1.2
    }
    const living = m.soldiers.filter((s) => !s.dead)
    for (const s of living) {
      if (s.dead) continue
      if (s.mode === 'fight') {
        const foe = m.soldiers.find((x) => x.id === s.foe)
        if (!foe || foe.dead) {
          s.mode = 'walk'
          s.foe = null
          continue
        }
        s.left -= dt
        if (s.left <= 0) {
          // The fight is decided: one of the two falls, the other marches on.
          const loser = rand() < 0.5 ? s : foe
          fall(m, loser, 'fight')
          m.events.push({ k: 'fell', s: loser.id })
          const winner = loser === s ? foe : s
          winner.mode = 'walk'
          winner.foe = null
        }
        continue
      }
      s.x += DIR[s.team] * s.speed * dt
      // A foe just ahead: the two stop and fight (one already fighting someone is fought all the same).
      const foe = living.find((e) => !e.dead && e.team !== s.team && Math.abs(e.x - s.x) < MEET)
      if (foe) {
        const left = between(rand, FIGHT)
        s.mode = 'fight'
        s.foe = foe.id
        s.left = left
        if (foe.mode !== 'fight') {
          foe.mode = 'fight'
          foe.foe = s.id
          foe.left = left
        }
      }
      const enemyTower = TOWER_X[enemyOf(s.team)]
      if (Math.abs(s.x - enemyTower) <= TOWER_REACH && !m.winner) {
        m.winner = s.team === 'blue' ? m.players[0] : m.players[1]
        m.events.push({ k: 'reach', team: s.team })
      }
    }
    bursts(m)
    if (m.botId) botThrows(m, dt)
    m.soldiers = m.soldiers.filter((s) => !s.dead || m.time - s.dead.at < DEAD_KEEP)
    m.soldiers.forEach((s) => (s.x = Math.max(0, Math.min(W, s.x))))
  }

  function tickMatch(m) {
    const at = now()
    for (const id of humans(m)) {
      if (at - (m.heardAt[id] || 0) > QUIET_MS && m.ready.has(id)) {
        m.ready.delete(id)
        pause(m)
      }
    }
    if (m.phase === 'waiting' && m.players.every((id) => m.ready.has(id))) {
      begin(m, 'countdown', COUNTDOWN_MS)
      if (!m.begun) {
        m.begun = true
        onBegin(m.gameId)
      }
    } else if (m.phase === 'countdown' && at >= m.phaseUntil) begin(m, 'playing', 0)
    else if (m.phase === 'playing') {
      m.tick += 1
      battle(m, TICK_MS / 1000)
      if (m.winner) {
        onFinish(m.gameId, m.winner)
        m.phase = 'finished'
      }
    }
    tell(m)
    const lastHeard = Math.max(0, ...humans(m).map((id) => m.heardAt[id] || 0))
    if (m.phase === 'finished' || at - lastHeard > FORGET_MS) {
      matches.delete(m.gameId)
      for (const id of m.players) lastFrameAt.delete(`${id}:${m.gameId}`)
    }
  }

  function tick() {
    for (const m of [...matches.values()]) tickMatch(m)
    if (!matches.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }

  return { handleFrame, tick, matches, stop: () => timer && clearInterval(timer) }
}
