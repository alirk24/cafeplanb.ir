import { DIR, FIELD_W, RELOAD_SECONDS, TOWER_REACH, TOWER_X, bodyInView, distanceFrom, hitInView, laneOf } from '../shared/battle.js'

/**
 * Tower battle played live (product owner, 2026-11-25; the field and what a shot hits are in shared/battle.js): the
 * server runs each match and both phones draw it. Over the app's socket a phone sends `{ type: 'battle', gameId,
 * ready, shot, leave }`: `ready` about twice a second while its player is in the match, and a shot as it is fired:
 * `{ x, y, tick, ahead }`, where on the player's own picture (the field seen in depth from their tower, see
 * shared/battle.js) the crosshair was, and which frame the phone was drawing (`tick`, carried `ahead` seconds on). The shot is judged against the soldiers as that phone showed
 * them, so a moment's delay on the network does not turn a hit into a miss.
 *
 * The server sends both players `{ type: 'battle', gameId, phase, … }` every tick (see `frameOf`). A match goes:
 * waiting (until both have tapped "ready"), a countdown, the battle, finished. A player not heard from for a few
 * seconds pauses it (the soldiers stand where they are) until both are back. Only the winner is kept in the
 * database (`onFinish`); the battle itself lives here, in memory.
 *
 * The challenger holds the blue tower, the one invited the red. Against the computer, it plays the other sniper.
 */

export const TICK_MS = 100
const COUNTDOWN_MS = 3000
const QUIET_MS = 3000
const FORGET_MS = 60_000
const MIN_FRAME_GAP_MS = 80
/** Soldiers: how fast they march (screen widths a second), how near two foes must be to fight, how long a fight lasts. */
const SPEED = [0.045, 0.062]
const MEET = 0.03
const FIGHT = [1, 2.2]
/** How long a fallen soldier lies on the field before he is gone (seconds). */
const DEAD_KEEP = 3
/** How many ticks of the soldiers' places are kept, to judge a shot by what the phone showed. */
const HISTORY = 30
/** The most a phone may carry the soldiers forward past its last frame (seconds). */
const MOST_AHEAD = 0.3
/** How the computer snipes at each level: seconds between shots, and its chance of a headshot and of a body hit. */
const BOT = {
  easy: { every: [3.2, 4.6], head: 0.2, body: 0.35 },
  medium: { every: [2.2, 3.2], head: 0.4, body: 0.35 },
  hard: { every: [1.4, 2.1], head: 0.6, body: 0.3 },
}

const between = (rand, [a, b]) => a + (b - a) * rand()
const keep3 = (v) => Math.round(v * 1000) / 1000

/**
 * The live matches. `send(userId, event)` reaches a member's open sockets; `loadGame(gameId, userId)` finds the
 * game for a member of it, still being played: `{ players: [blue, red], botId, botLevel }`, or null;
 * `onBegin(gameId)` notes that a match has begun; `onFinish(gameId, winner)` saves the result.
 */
export function createBattleLive({ send, loadGame, onBegin = () => {}, onFinish, now = () => Date.now(), rand = Math.random, autoTick = true }) {
  const matches = new Map()
  const lastFrameAt = new Map()
  let timer = null

  const humans = (m) => m.players.filter((id) => id !== m.botId)
  const teamOf = (m, id) => (id === m.players[0] ? 'blue' : 'red')

  function frameOf(m) {
    return {
      type: 'battle',
      gameId: m.gameId,
      phase: m.phase,
      countdown: m.phase === 'countdown' ? Math.max(1, Math.ceil((m.phaseUntil - now()) / 1000)) : 0,
      ready: [...m.ready],
      tick: m.tick,
      time: keep3(m.time),
      // Each soldier: id, side (0 blue, 1 red), where, how fast, what he is doing (0 marching, 1 fighting,
      // 2 fallen), how he fell (1 a headshot), and how long ago.
      soldiers: m.soldiers.map((s) => [
        s.id,
        s.team === 'blue' ? 0 : 1,
        keep3(s.x),
        keep3(s.speed),
        s.dead ? 2 : s.mode === 'fight' ? 1 : 0,
        s.dead?.kind === 'head' ? 1 : 0,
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
      ready: new Set(),
      heardAt: {},
      shotAt: {},
      phase: 'waiting',
      phaseUntil: 0,
      begun: false,
      tick: 0,
      time: 0,
      soldiers: [],
      nextId: 1,
      spawnIn: { blue: 0.4, red: 0.4 },
      history: [],
      events: [],
      stats: { [blue]: { kills: 0, heads: 0 }, [red]: { kills: 0, heads: 0 } },
      botIn: 4,
      winner: null,
    }
  }

  /** A phone's frame. Anything not from a player of a game being played is ignored. */
  function handleFrame(userId, frame) {
    const gameId = typeof frame?.gameId === 'string' ? frame.gameId : ''
    if (!gameId || gameId.length > 64) return
    const at = now()
    const key = `${userId}:${gameId}`
    if (at - (lastFrameAt.get(key) || 0) < MIN_FRAME_GAP_MS && !frame.shot && !frame.leave) return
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
    if (frame.shot && m.phase === 'playing') shoot(m, userId, frame.shot)
  }

  function pause(m) {
    if (m.phase !== 'finished') m.phase = 'waiting'
  }

  /** Kills soldier `s`, by a shot to the head or body, or in a fight. */
  function fall(m, s, kind) {
    s.dead = { kind, at: m.time }
    s.mode = 'dead'
  }

  /**
   * A sniper's shot at `shot.x, shot.y`, judged against the soldiers as the shooter's phone drew them: the places
   * kept for frame `shot.tick`, each marching one carried `shot.ahead` seconds forward. Only the other side's
   * soldiers can be hit (a shot passes over one's own), and only one still standing now.
   */
  function shoot(m, userId, shot) {
    const at = m.time
    if (at - (m.shotAt[userId] ?? -10) < RELOAD_SECONDS - 0.05) return
    const x = Number(shot.x)
    const y = Number(shot.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    m.shotAt[userId] = at
    const ahead = Math.max(0, Math.min(MOST_AHEAD, Number(shot.ahead) || 0))
    const seen = m.history.find((h) => h.tick === Number(shot.tick))?.soldiers ?? m.soldiers.map(snapshot)
    const team = teamOf(m, userId)
    const enemy = team === 'blue' ? 'red' : 'blue'
    let result = null
    let target = null
    // Nearest the shooter first: one in front hides one behind.
    const placed = seen
      .filter((was) => was.team === enemy && was.mode !== 'dead')
      .map((was) => ({ was, x: was.x + (was.mode === 'walk' ? DIR[was.team] * was.speed * ahead : 0) }))
      .sort((a, b) => distanceFrom(team, a.x) - distanceFrom(team, b.x))
    for (const { was, x: sx } of placed) {
      const s = m.soldiers.find((x2) => x2.id === was.id)
      if (!s || s.dead) continue
      const hit = hitInView(team, sx, laneOf(was.id), { x, y })
      if (hit) {
        result = hit
        target = s
        break
      }
    }
    if (target) {
      fall(m, target, result)
      m.stats[userId].kills += 1
      if (result === 'head') m.stats[userId].heads += 1
    }
    m.events.push({ k: 'shot', by: userId, x: keep3(x), y: keep3(y), hit: result === 'head' ? 2 : result ? 1 : 0, s: target?.id ?? null })
  }

  const snapshot = (s) => ({ id: s.id, team: s.team, x: s.x, speed: s.speed, mode: s.dead ? 'dead' : s.mode })

  /** The computer's sniper: now and then, at the human's soldier nearest its tower, more surely at harder levels. */
  function botShoots(m, dt) {
    m.botIn -= dt
    if (m.botIn > 0) return
    const style = BOT[m.botLevel] ?? BOT.medium
    m.botIn = between(rand, style.every)
    const own = teamOf(m, m.botId)
    const enemy = own === 'blue' ? 'red' : 'blue'
    const targets = m.soldiers.filter((s) => s.team === enemy && !s.dead).sort((a, b) => Math.abs(a.x - TOWER_X[own]) - Math.abs(b.x - TOWER_X[own]))
    const s = targets[0]
    if (!s) return
    const roll = rand()
    // Where the computer's shot lands, on its own picture.
    const body = bodyInView(own, s.x, laneOf(s.id))
    if (roll < style.head) {
      fall(m, s, 'head')
      m.stats[m.botId].kills += 1
      m.stats[m.botId].heads += 1
      m.events.push({ k: 'shot', by: m.botId, x: keep3(body.head.x), y: keep3(body.head.y), hit: 2, s: s.id })
    } else if (roll < style.head + style.body) {
      fall(m, s, 'body')
      m.stats[m.botId].kills += 1
      m.events.push({ k: 'shot', by: m.botId, x: keep3(body.hip.x), y: keep3(body.hip.y - 0.01), hit: 1, s: s.id })
    } else {
      m.events.push({ k: 'shot', by: m.botId, x: keep3(body.head.x + (rand() - 0.5) * 0.06), y: keep3(body.head.y - 0.02), hit: 0, s: null })
    }
  }

  /** One tick of the battle: soldiers come out, march, meet, fight; one reaching the other tower ends it. */
  function battle(m, dt) {
    m.time += dt
    for (const team of ['blue', 'red']) {
      m.spawnIn[team] -= dt
      if (m.spawnIn[team] > 0) continue
      m.soldiers.push({
        id: m.nextId,
        team,
        x: TOWER_X[team] + DIR[team] * 0.04,
        speed: between(rand, SPEED) + Math.min(0.03, m.time * 0.0002),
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
      const enemyTower = s.team === 'blue' ? TOWER_X.red : TOWER_X.blue
      if (Math.abs(s.x - enemyTower) <= TOWER_REACH && !m.winner) {
        m.winner = s.team === 'blue' ? m.players[0] : m.players[1]
        m.events.push({ k: 'reach', team: s.team })
      }
    }
    if (m.botId) botShoots(m, dt)
    m.soldiers = m.soldiers.filter((s) => !s.dead || m.time - s.dead.at < DEAD_KEEP)
    m.soldiers.forEach((s) => (s.x = Math.max(0, Math.min(FIELD_W, s.x))))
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
      m.history.push({ tick: m.tick, soldiers: m.soldiers.map(snapshot) })
      if (m.history.length > HISTORY) m.history.shift()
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
