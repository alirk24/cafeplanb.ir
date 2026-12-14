import { useEffect, useRef, useState } from 'react'
import { tiltFrom, type Vec } from './balance'

/** How the tilt is read: the phone's sensor, or (without one) the arrow keys and a finger or the mouse. */
export type TiltControl = 'sensor' | 'manual'

/** How long a game waits for the first sensor reading before it offers the keys and dragging instead. */
const SENSOR_WAIT_MS = 1000
/** How far the arrow keys tilt (as the sine of the angle). */
const KEY_TILT = 0.55

/** iOS asks before a page may read the phone's tilt; elsewhere this is not there. */
type OrientationPermission = { requestPermission?: () => Promise<'granted' | 'denied'> }

const NO_SENSOR = 'این دستگاه حسگر حرکت ندارد؛ با کلیدهای جهت یا کشیدن انگشت روی صفحهٔ بازی کن.'

/**
 * The phone's tilt for the one-player tilt games (balance, tightrope, ball and holes; product owner 2026-11-25),
 * read the same way in each: `begin()` (on the start tap, where iOS may ask) takes how the phone is held then as
 * level; `read(dt)` gives the tilt now, each axis from -1 to 1 (x to the right, y towards the bottom of the
 * screen), turned with the screen. Without a sensor, or with it refused, the arrow keys (and WASD) and dragging
 * on the game's canvas (`dragHandlers`) tilt instead, and `note` says so.
 */
export function useTilt(isPlaying: () => boolean) {
  const [control, setControl] = useState<TiltControl>('sensor')
  const [note, setNote] = useState('')
  const controlRef = useRef<TiltControl>('sensor')
  const reading = useRef<{ beta: number; gamma: number } | null>(null)
  const level = useRef<{ beta: number; gamma: number } | null>(null)
  const keys = useRef<Vec>({ x: 0, y: 0 })
  const tilt = useRef<Vec>({ x: 0, y: 0 })
  const playing = useRef(isPlaying)
  useEffect(() => {
    playing.current = isPlaying
  })

  const switchTo = (mode: TiltControl, why = '') => {
    controlRef.current = mode
    setControl(mode)
    setNote(why)
  }

  useEffect(() => {
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return
      reading.current = { beta: e.beta, gamma: e.gamma }
    }
    window.addEventListener('deviceorientation', onTilt)
    return () => window.removeEventListener('deviceorientation', onTilt)
  }, [])

  useEffect(() => {
    const AXES: Record<string, [keyof Vec, number]> = {
      ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1],
      a: ['x', -1], d: ['x', 1], w: ['y', -1], s: ['y', 1],
    }
    const press = (e: KeyboardEvent, down: boolean) => {
      const axis = AXES[e.key]
      if (!axis || !playing.current()) return
      e.preventDefault()
      keys.current = { ...keys.current, [axis[0]]: down ? axis[1] * KEY_TILT : 0 }
      if (!down && !keys.current.x && !keys.current.y) tilt.current = { x: 0, y: 0 }
    }
    const down = (e: KeyboardEvent) => press(e, true)
    const up = (e: KeyboardEvent) => press(e, false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  /** On the start tap: asks iOS for the sensor, and starts reading; falls back to keys and dragging without one. */
  async function begin() {
    tilt.current = { x: 0, y: 0 }
    keys.current = { x: 0, y: 0 }
    level.current = null
    reading.current = null
    const permission = (window.DeviceOrientationEvent as unknown as OrientationPermission | undefined)?.requestPermission
    let mode: TiltControl = 'sensor'
    if (permission) {
      try {
        if ((await permission()) !== 'granted') mode = 'manual'
      } catch {
        mode = 'manual'
      }
    } else if (!('DeviceOrientationEvent' in window)) {
      mode = 'manual'
    }
    switchTo(mode, mode === 'manual' ? NO_SENSOR : '')
    if (mode === 'sensor') {
      // No reading at all after a moment (a computer, most likely): the keys and dragging take over.
      window.setTimeout(() => {
        if (!reading.current && playing.current() && controlRef.current === 'sensor') switchTo('manual', NO_SENSOR)
      }, SENSOR_WAIT_MS)
    }
  }

  /** The tilt now; `dt` (seconds since the last frame) eases the keys' tilt in. */
  function read(dt: number): Vec {
    if (controlRef.current === 'sensor') {
      const r = reading.current
      if (r && !level.current) level.current = r
      if (r && level.current) tilt.current = tiltFrom(r.beta, r.gamma, level.current, screen.orientation?.angle ?? 0)
    } else if (keys.current.x || keys.current.y) {
      const ease = Math.min(1, dt * 8)
      tilt.current = {
        x: tilt.current.x + (keys.current.x - tilt.current.x) * ease,
        y: tilt.current.y + (keys.current.y - tilt.current.y) * ease,
      }
    }
    return tilt.current
  }

  /** Dragging on the canvas tilts towards the finger (or the mouse), for playing without a sensor. */
  function drag(e: React.PointerEvent<HTMLCanvasElement>) {
    if (controlRef.current !== 'manual' || !playing.current() || e.buttons === 0) return
    const box = e.currentTarget.getBoundingClientRect()
    const clamp = (v: number) => Math.max(-1, Math.min(1, v))
    tilt.current = {
      x: clamp(((e.clientX - box.left) / box.width - 0.5) * 2),
      y: clamp(((e.clientY - box.top) / box.height - 0.5) * 2),
    }
  }
  const dragHandlers = {
    onPointerDown: drag,
    onPointerMove: drag,
    onPointerUp: () => {
      if (controlRef.current === 'manual') tilt.current = { x: 0, y: 0 }
    },
  }

  return { begin, read, control, note, setNote, dragHandlers, current: tilt }
}
