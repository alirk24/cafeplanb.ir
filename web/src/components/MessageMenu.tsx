import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/** The six reactions, the same set and order as Belavo. */
export const REACTIONS = ['❤️', '👍', '👎', '😂', '😢', '🔥'] as const

/** Keyboards add or drop the emoji variation selector; reactions are compared without it. */
export const sameReaction = (a: string | undefined, b: string | undefined) =>
  Boolean(a && b) && a!.replace(/️/g, '') === b!.replace(/️/g, '')

export type MenuAction = {
  label: string
  destructive?: boolean
  disabled?: boolean
  /** The menu stays open after this action: whoever opened the menu closes it when the work is over. */
  keepOpen?: boolean
  /** A notification dot beside the label: something behind this choice is waiting. */
  dot?: boolean
  run: () => void
}

/** The space kept between the bubble and the strip above it and the panel below it, and from the screen edges. */
const GAP_PX = 8
const MARGIN_PX = 10

type Props = {
  /** What the menu belongs to (a bubble, or a row of the chat list); the menu is placed around it on screen. */
  anchor: HTMLElement
  /** My own message: the menu hangs from its right edge and offers no reactions. The chat list uses it too. */
  mine: boolean
  /** What a screen reader calls the menu, when it is not a message's. */
  label?: string
  /** The space between the lit item and the menu, when the item's lit card reaches past its own box. */
  gap?: number
  /** Just the menu under its button: nothing dims and nothing is lit. For a button that is not itself the subject. */
  plain?: boolean
  /** A panel only as wide as its short labels need. */
  narrow?: boolean
  /** My reaction on this message, if any: it is marked in the strip, and picking it again removes it. */
  myReaction?: string
  onReact?: (emoji: string | null) => void
  actions: MenuAction[]
  onClose: () => void
}

/**
 * The menu a tapped message opens, laid out like Belavo's: the whole chat dims and a copy of the message is drawn
 * lit on top of it, exactly where the message is: the bubble with any reaction hanging from it, or for a message
 * that is only emoji just the emoji, with no box around them. The six reactions sit in a capsule above it and the
 * actions in a panel below it. Near the top or
 * bottom of the screen the strip and the panel stay on screen rather than follow the bubble off it. A tap
 * outside, a pick, an action, Escape or scrolling closes it.
 */
export default function MessageMenu({ anchor, mine, label, gap = GAP_PX, plain, narrow, myReaction, onReact, actions, onClose }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{
    box: DOMRect
    stripTop: number
    panelTop: number
    stripX: number
    panelX: number
  } | null>(null)

  // Measured before the first paint, so the menu appears in place instead of jumping there.
  useLayoutEffect(() => {
    const box = anchor.getBoundingClientRect()
    const stripBox = strip.current?.getBoundingClientRect()
    const panelBox = panel.current?.getBoundingClientRect()
    if (!panelBox) return
    // The lit copy. It is a picture of the message, not a second control: no id, no focus, hidden from readers.
    const lit = anchor.cloneNode(true) as HTMLElement
    for (const name of ['id', 'role', 'tabindex', 'aria-haspopup', 'aria-expanded']) lit.removeAttribute(name)
    // Outside the chat it loses what it inherited there, so the size it had is pinned on it.
    lit.style.fontSize = getComputedStyle(anchor).fontSize
    lit.style.width = `${box.width}px`
    lit.style.maxWidth = 'none'
    lit.style.margin = '0'
    if (!plain) copy.current?.replaceChildren(lit)
    // A reaction hangs below the bubble's edge; the actions start under it, not on it.
    const reactions = anchor.querySelector('.social-reactions')?.getBoundingClientRect()
    const bottom = Math.max(box.bottom, reactions?.bottom ?? 0)
    const clampX = (width: number) => {
      // My bubble is on the right, so its menu hangs from its right edge; theirs from its left edge.
      const wanted = mine ? box.right - width : box.left
      return Math.max(MARGIN_PX, Math.min(window.innerWidth - width - MARGIN_PX, wanted))
    }
    setPlace({
      box,
      stripTop: Math.max(MARGIN_PX, box.top - (stripBox?.height ?? 0) - gap),
      panelTop: Math.min(window.innerHeight - panelBox.height - MARGIN_PX, bottom + gap),
      stripX: clampX(stripBox?.width ?? 0),
      panelX: clampX(panelBox.width),
    })
  }, [anchor, mine, gap, plain])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    // The menu is fixed to the screen; once the chat moves under it, it no longer points at its bubble.
    // Captured, since it is the message list that scrolls, not the window, and scroll events do not bubble.
    window.addEventListener('scroll', onClose, { passive: true, capture: true })
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onClose, { capture: true })
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const shown = place ? ' shown' : ''
  return createPortal(
    <div className={`msg-menu${plain ? ' plain' : ''}`} role="dialog" aria-modal aria-label={label || 'واکنش و گزینه‌های پیام'}>
      <div className="msg-menu-backdrop" onClick={onClose} />
      <div
        ref={copy}
        className="msg-menu-copy"
        dir="rtl"
        aria-hidden
        style={place ? { top: place.box.top, left: place.box.left } : undefined}
      />
      {/* Nobody reacts to their own message, so my bubbles open with the actions only. */}
      {!mine && onReact && (
        <div
          ref={strip}
          className={`msg-menu-strip${shown}`}
          style={place ? { top: place.stripTop, left: place.stripX } : undefined}
        >
          {REACTIONS.map((emoji) => {
            const picked = sameReaction(myReaction, emoji)
            return (
              <button
                key={emoji}
                type="button"
                className={picked ? 'picked' : ''}
                aria-pressed={picked}
                aria-label={`واکنش ${emoji}`}
                onClick={() => {
                  onReact?.(picked ? null : emoji)
                  onClose()
                }}
              >
                {emoji}
              </button>
            )
          })}
        </div>
      )}
      <div
        ref={panel}
        className={`msg-menu-panel social-bubble-actions${narrow ? ' narrow' : ''}${shown}`}
        style={place ? { top: place.panelTop, left: place.panelX } : undefined}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className={action.destructive ? 'danger' : ''}
            disabled={action.disabled}
            onClick={() => {
              if (!action.keepOpen) onClose()
              action.run()
            }}
          >
            {action.label}
            {action.dot && <span className="msg-menu-dot" role="img" aria-label="نوبت تو" />}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}
