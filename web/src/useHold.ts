import { useRef, type MouseEvent, type PointerEvent } from 'react'

/** How long a finger (or the mouse button) has to stay down, and how far it may drift, to count as a hold. */
const HOLD_MS = 450
const HOLD_MOVE_PX = 8
const TICK_MS = 12
/** A long-press menu event this soon after a hold belongs to that same press. */
const SAME_PRESS_MS = 1000

// iOS has no vibration API. Safari does give a tick when a "switch" checkbox is toggled, so one is kept off
// screen and toggled through its label. Where neither exists nothing happens, which is fine: the tick is a
// nicety, never the only sign that the hold was taken.
let switchLabel: HTMLLabelElement | null = null

/** A short tick under the finger, where the device can give one. */
export function haptic() {
  try {
    if (navigator.vibrate?.(TICK_MS)) return
    if (!switchLabel) {
      switchLabel = document.createElement('label')
      switchLabel.setAttribute('aria-hidden', 'true')
      switchLabel.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.setAttribute('switch', '')
      box.tabIndex = -1
      switchLabel.append(box)
      document.body.append(switchLabel)
    }
    switchLabel.click()
  } catch {
    // No tick on this device.
  }
}

/**
 * Press-and-hold, for the menus that open from a message or a chat. `handlers(onHold)` goes on the element:
 * holding still for a moment calls `onHold` with it (and ticks); lifting early, drifting or scrolling cancels.
 * A right-click, and the long-press menu some phones raise themselves, count as a hold too. `wasHeld()` tells
 * the element's own click handler that the press just released was a hold, not a tap, and forgets it.
 */
export function useHold() {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const heldAt = useRef(0)
  const from = useRef({ x: 0, y: 0 })
  const cancel = () => window.clearTimeout(timer.current)

  const handlers = (onHold: (el: HTMLElement) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const el = e.currentTarget
      held.current = false
      from.current = { x: e.clientX, y: e.clientY }
      cancel()
      timer.current = window.setTimeout(() => {
        held.current = true
        heldAt.current = Date.now()
        haptic()
        onHold(el)
      }, HOLD_MS)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > HOLD_MOVE_PX) cancel()
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      e.preventDefault()
      cancel()
      // The phone's own long-press arrives just after the timer has already opened the menu: once is enough.
      if (Date.now() - heldAt.current < SAME_PRESS_MS) return
      held.current = true
      onHold(e.currentTarget)
    },
  })

  return {
    handlers,
    wasHeld: () => {
      const was = held.current
      held.current = false
      return was
    },
    /** Forget a hold whose release never reached the element (the menu took it). */
    reset: () => {
      held.current = false
    },
  }
}
