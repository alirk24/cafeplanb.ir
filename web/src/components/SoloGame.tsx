import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { clearUserToken, fetchMe, getUserToken, keptAnswer, saveSoloBest } from '../api'
import type { Vec } from '../balance'
import { playSound, type Sound } from '../sound'
import { useTilt } from '../useTilt'
import type { SoloGameKind, User } from '../types'
import Confetti from './Confetti'
import GameArt from './GameArt'
import GameBar from './GameBar'
import SoundToggle from './SoundToggle'

/** How long after the game's last sound a new record's fanfare plays (milliseconds). */
const RECORD_FANFARE_MS = 800

type Phase = 'ready' | 'playing' | 'paused' | 'over'

/**
 * One tilt game, as the shell below runs it: `reset` before a game, `frame` for each frame (the tilt now, each axis
 * -1 to 1), `draw` onto the canvas (its CSS size in pixels), and the score as kept on the account.
 */
export type SoloEngine = {
  reset: () => void
  /**
   * Moves the game on `dt` seconds; `buzz` asks for a short vibration (milliseconds), `sound` for one of the games'
   * sounds (at `pitch`), `over` ends the game.
   */
  frame: (dt: number, tilt: Vec) => { over: boolean; buzz?: number; sound?: Sound; pitch?: number }
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number, tilt: Vec) => void
  /** The score now, in the unit the server keeps (a whole number). */
  score: () => number
  /** What the header shows while playing (the time, the distance, the level). */
  live: () => string
  /**
   * For a game played by touch (`controls="touch"`): a finger (or the mouse) put down, moved or lifted on the canvas,
   * at (`x`, `y`) in its CSS pixels, the canvas being `width` by `height`; `mouse` when it is a mouse (it then moves
   * over the canvas with no button down too).
   */
  pointer?: (kind: 'down' | 'move' | 'up', x: number, y: number, width: number, height: number, mouse: boolean) => void
  /**
   * A game's one button while playing (the space bar too), round and laid over the board's lower right where the
   * right thumb rests: what it is called (for a screen reader), its icon, and what it does.
   */
  action?: { label: string; icon: ReactNode; press: () => void }
}

type Props = {
  game: SoloGameKind
  title: string
  engine: SoloEngine
  /** A score, as shown. */
  format: (score: number) => string
  /** The start screen's heading (no lines of explanation: product owner, 2026-11-25). */
  intro: { heading: string; text?: string }
  /** The end screen's heading, for the score the game ended with. */
  overHeading: (score: number) => string
  /** What the canvas shows, for a screen reader. */
  label: string
  /** The canvas's shape, width over height (1: a square). */
  aspect?: number
  className?: string
  /** How it is played: tilting the phone (the default), or touching the board (the engine's `pointer`). */
  controls?: 'tilt' | 'touch'
}

/**
 * The shell of each one-player tilt game (balance, tightrope, ball and holes; product owner 2026-11-25): signed in
 * only, the start, pause and end screens, the frame loop, the screen kept on while playing, a pause when the page
 * is left, and the member's best kept on their account. The game itself is the `engine`.
 */
export default function SoloGame({ game, title, engine, format, intro, overHeading, label, aspect = 1, className, controls = 'tilt' }: Props) {
  const touch = controls === 'touch'
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  const [phase, setPhase] = useState<Phase>('ready')
  const [shown, setShown] = useState('')
  const [last, setLast] = useState<{ score: number; record: boolean } | null>(null)
  const [saveNote, setSaveNote] = useState('')

  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef(0)
  const lastFrame = useRef(0)
  const phaseRef = useRef<Phase>('ready')
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null)
  const tilt = useTilt(() => phaseRef.current === 'playing')
  const tiltNow = tilt.current

  useEffect(() => {
    if (!getUserToken()) {
      const t = window.setTimeout(() => setAuthChecking(false), 0)
      return () => window.clearTimeout(t)
    }
    let live = true
    fetchMe()
      .then((data) => live && setUser(data.user))
      .catch(() => clearUserToken())
      .finally(() => live && setAuthChecking(false))
    return () => {
      live = false
    }
  }, [])

  const setPhaseBoth = (next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }

  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const width = el.clientWidth
    const height = el.clientHeight
    if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
      el.width = Math.round(width * ratio)
      el.height = Math.round(height * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    engine.draw(ctx, width, height, tiltNow.current)
  }, [engine, tiltNow])

  const stopLoop = () => {
    cancelAnimationFrame(frame.current)
    wakeLock.current?.release().catch(() => undefined)
    wakeLock.current = null
  }

  const best = user?.soloBest?.[game] ?? (game === 'balance' ? user?.balanceBest ?? 0 : 0)

  const finish = useCallback(async () => {
    stopLoop()
    setPhaseBoth('over')
    navigator.vibrate?.(180)
    const score = engine.score()
    const record = score > best
    setLast({ score, record })
    if (!record) return
    window.setTimeout(() => playSound('win'), RECORD_FANFARE_MS)
    try {
      setUser(await saveSoloBest(game, score))
    } catch {
      setSaveNote('رکورد ذخیره نشد؛ اینترنت را نگاه کن.')
    }
  }, [best, engine, game])

  // One frame of the game, kept in a ref so each frame can ask for the next with the latest version of it.
  const loop = useRef<(now: number) => void>(() => undefined)
  const nextFrame = () => {
    frame.current = requestAnimationFrame((now) => loop.current(now))
  }
  useEffect(() => {
    loop.current = (now: number) => {
      if (phaseRef.current !== 'playing') return
      // A long gap (a slow frame, a tab in the background) moves the game on at most a twentieth of a second.
      const dt = Math.min(0.05, (now - (lastFrame.current || now)) / 1000)
      lastFrame.current = now
      const result = engine.frame(dt, touch ? { x: 0, y: 0 } : tilt.read(dt))
      draw()
      setShown(engine.live())
      if (result.buzz) navigator.vibrate?.(result.buzz)
      if (result.sound) playSound(result.sound, result.pitch)
      if (result.over) {
        finish()
        return
      }
      nextFrame()
    }
  }, [draw, engine, finish, tilt, touch])

  function run() {
    setPhaseBoth('playing')
    lastFrame.current = 0
    nextFrame()
    // Keep the screen on while playing, where the browser allows it.
    const lockable = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }
    lockable.wakeLock?.request('screen').then((lock) => (wakeLock.current = lock), () => undefined)
  }

  async function start() {
    setSaveNote('')
    setLast(null)
    engine.reset()
    setShown(engine.live())
    // iOS asks the member for the sensor, and only on a tap: this is that tap. A game played by touch needs none.
    if (!touch) await tilt.begin()
    playSound('go')
    run()
  }

  // The game's button from the keyboard too: the space bar, while playing.
  useEffect(() => {
    if (!engine.action) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || phaseRef.current !== 'playing') return
      e.preventDefault()
      engine.action?.press()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [engine])

  /** A finger on the canvas, handed to a game played by touch. */
  const pointer = (kind: 'down' | 'move' | 'up', e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phaseRef.current !== 'playing') return
    if (kind === 'down') {
      try {
        // Kept on the board while the finger slides past its edge.
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // A pointer the browser no longer knows (lifted already): the board still hears it while it is over it.
      }
    }
    const box = e.currentTarget.getBoundingClientRect()
    engine.pointer?.(kind, e.clientX - box.left, e.clientY - box.top, box.width, box.height, e.pointerType === 'mouse')
  }
  const touchHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => pointer('down', e),
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => pointer('move', e),
    onPointerUp: (e: React.PointerEvent<HTMLCanvasElement>) => pointer('up', e),
    onPointerCancel: (e: React.PointerEvent<HTMLCanvasElement>) => pointer('up', e),
  }

  // Leaving the page (another app, the screen off) pauses the game, so nothing is lost unseen.
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === 'hidden' && phaseRef.current === 'playing') {
        stopLoop()
        setPhaseBoth('paused')
      }
    }
    document.addEventListener('visibilitychange', away)
    return () => {
      document.removeEventListener('visibilitychange', away)
      stopLoop()
    }
  }, [])

  // The game drawn at rest before the first one, and kept drawn when the window changes size.
  useEffect(() => {
    engine.reset()
    draw()
    const redraw = () => draw()
    window.addEventListener('resize', redraw)
    return () => window.removeEventListener('resize', redraw)
  }, [draw, engine, authChecking])

  if (authChecking) {
    return (
      <div className="skills-page">
        <div className="app-shell">
          <p className="empty">در حال بررسی ورود…</p>
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/skills" replace />

  const overlay: ReactNode =
    phase === 'over' && last ? (
      <>
        <h2>{overHeading(last.score)}</h2>
        <p className="solo-result">{format(last.score)}</p>
        {last.record && <p className="solo-record">رکورد جدید! 🎉</p>}
      </>
    ) : phase === 'paused' ? (
      <h2>بازی نگه داشته شد</h2>
    ) : (
      <>
        <h2>{intro.heading}</h2>
        {intro.text && <p>{intro.text}</p>}
      </>
    )

  return (
    <div className={`solo-page ${className ?? ''}`} style={{ '--aspect': aspect } as CSSProperties}>
      {/* The same bar as every game's (GameBar): one player, so the capsule holds the game itself (its picture, its
          name, the score while playing, else my record), and back. */}
      <GameBar
        picture={<GameArt kind={game} />}
        name={title}
        line={phase === 'playing' && shown ? shown : best > 0 ? `رکورد تو: ${format(best)}` : 'هنوز رکوردی نداری'}
        back={{ label: 'بازگشت به بازی‌ها', to: '/fun' }}
      />

      {/* Sound, as in the two-player games: at the game's top left corner, above it, in the same look. */}
      <div className="solo-tools">
        <SoundToggle />
      </div>
      <div className="solo-stage" style={{ aspectRatio: String(aspect), '--aspect': aspect } as CSSProperties}>
        <canvas ref={canvas} className="solo-canvas" role="img" aria-label={label} {...(touch ? touchHandlers : tilt.dragHandlers)} />
        {phase === 'over' && last?.record && <Confetti />}
        {engine.action && phase === 'playing' && (
          <button
            type="button"
            className="solo-action"
            aria-label={engine.action.label}
            // On the press, not the release: a shot is about timing.
            onPointerDown={(e) => {
              e.preventDefault()
              engine.action?.press()
            }}
          >
            {engine.action.icon}
          </button>
        )}
        {phase !== 'playing' && (
          <div className="solo-overlay" role="dialog" aria-modal={false} aria-label={title}>
            {overlay}
            <button type="button" className="btn btn-primary" onClick={() => (phase === 'paused' ? run() : start())}>
              {phase === 'paused' ? 'ادامه' : phase === 'over' ? 'دوباره' : 'شروع'}
            </button>
          </div>
        )}
      </div>
      {(saveNote || (!touch && tilt.note)) && <p className="solo-note">{saveNote || tilt.note}</p>}
    </div>
  )
}

