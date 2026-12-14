import { useRef } from 'react'
import type { PointerEvent, ReactNode } from 'react'

// Belavo's reply swipe (Motion+Chat): the finger's travel that starts a reply, how far the bubble can go, how the
// arrow grows in, and how clearly sideways the movement must be before it is taken as a swipe and not a scroll.
const THRESHOLD_PX = 56
const LIMIT_PX = 80
const ARROW_START_SCALE = 0.4
const DOMINANCE = 1.5
const DECIDE_PX = 8
const HAPTIC_MS = 10
const CLICK_AFTER_SWIPE_MS = 300

type Props = {
  /** My own bubble (it sits on the start side); only used for alignment. */
  mine: boolean
  onReply: () => void
  /** The bubble: the part that moves. */
  children: ReactNode
}

/**
 * Swipe a message's row towards the middle of the chat to reply to it, as in Belavo. The whole width of the row
 * takes the swipe (the finger does not have to start on the bubble), and the bubble follows the finger with
 * growing resistance, a reply arrow fades and grows in where it was, a short buzz marks the threshold, and letting
 * go springs it back and, past the threshold, starts the reply. Touch and pen only, and only for a clearly
 * sideways movement, so scrolling the chat and selecting text with a mouse are untouched. With reduced motion the
 * bubble stays put and only the arrow shows. The bubble's "پاسخ" action does the same without a gesture.
 */
export default function ReplySwipe({ mine, onReply, children }: Props) {
  const content = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  // The gesture in progress. It is drawn by writing styles directly: a render per pointer move would be wasteful.
  const drag = useRef<{ id: number; x: number; y: number; swiping: boolean; travel: number; past: boolean } | null>(null)
  // A finished swipe must not also count as a tap on the bubble (which opens its actions).
  const swallowClick = useRef(false)

  // The chat is right-to-left, so "towards the middle" is leftwards; in a left-to-right page it would be rightwards.
  const towards = () => (getComputedStyle(content.current as Element).direction === 'rtl' ? -1 : 1)
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function draw(travel: number, animate: boolean) {
    const el = content.current
    const mark = arrow.current
    if (!el || !mark) return
    // Close to the finger at first, then slowing towards the limit (an exponential ease, no sudden stop).
    const offset = LIMIT_PX * (1 - Math.exp(-Math.max(travel, 0) / LIMIT_PX))
    const progress = Math.min(travel / THRESHOLD_PX, 1)
    el.style.transition = animate ? 'transform 0.35s cubic-bezier(0.3, 1.4, 0.5, 1)' : 'none'
    el.style.transform = reducedMotion() || travel === 0 ? '' : `translateX(${towards() * offset}px)`
    mark.style.transition = animate ? 'opacity 0.2s ease' : 'none'
    mark.style.opacity = String(progress)
    mark.style.transform = `translateY(-50%) scale(${ARROW_START_SCALE + (1 - ARROW_START_SCALE) * progress})`
    mark.classList.toggle('past', travel >= THRESHOLD_PX)
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' || !e.isPrimary) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, swiping: false, travel: 0, past: false }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = (e.clientX - d.x) * towards()
    const dy = e.clientY - d.y
    if (!d.swiping) {
      if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return
      // The wrong way, or not clearly sideways: this is a scroll (or nothing), and stays one.
      if (dx <= 0 || Math.abs(dx) < Math.abs(dy) * DOMINANCE) {
        drag.current = null
        return
      }
      d.swiping = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    d.travel = Math.max(dx, 0)
    const past = d.travel >= THRESHOLD_PX
    if (past && !d.past) navigator.vibrate?.(HAPTIC_MS)
    d.past = past
    draw(d.travel, false)
  }

  function finish(e: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.swiping) return
    // A browser may or may not send a click after a swipe. If it does, it comes at once; the flag is dropped
    // right after, so it can never eat a later, real tap.
    swallowClick.current = true
    window.setTimeout(() => {
      swallowClick.current = false
    }, CLICK_AFTER_SWIPE_MS)
    draw(0, true)
    if (!cancelled && d.travel >= THRESHOLD_PX) onReply()
  }

  return (
    <div
      className="reply-swipe"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onClickCapture={(e) => {
        if (!swallowClick.current) return
        swallowClick.current = false
        e.stopPropagation()
      }}
    >
      <div className={`social-slot${mine ? ' mine' : ''}`}>
        <div className="reply-swipe-bubble">
          <span ref={arrow} className="reply-swipe-arrow" aria-hidden>
            ↩
          </span>
          <div ref={content} className="reply-swipe-content">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
