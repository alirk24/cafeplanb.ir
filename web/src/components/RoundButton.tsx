import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'

type BackProps = {
  /** What a screen reader says; where it goes back to, when that helps. */
  label?: string
  /** A place to go to. Without it the button calls `onClick`. */
  to?: string
  onClick?: () => void
}

/**
 * The app's one back button, shaped like Safari's: a near-white circle with a thin chevron. Every screen that
 * goes back uses this, so they all look and measure the same.
 */
export function BackButton({ label = 'بازگشت', to, onClick }: BackProps) {
  const chevron = (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <path d="M14.5 5.5L8 12l6.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  if (to) {
    return (
      <Link to={to} className="round-btn" aria-label={label}>
        {chevron}
      </Link>
    )
  }
  return (
    <button type="button" className="round-btn" aria-label={label} onClick={onClick}>
      {chevron}
    </button>
  )
}

type OptionsProps = {
  label: string
  disabled?: boolean
  /** Gets the button itself, which is what the options menu is drawn around. */
  onOpen: (button: HTMLElement) => void
}

/** The back button's twin for a screen's own options: the same circle with three dots. */
export function OptionsButton({ label, disabled, onOpen }: OptionsProps) {
  return (
    <button
      type="button"
      className="round-btn"
      aria-label={label}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(e: MouseEvent<HTMLButtonElement>) => onOpen(e.currentTarget)}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden>
        <circle cx="5.5" cy="12" r="1.7" />
        <circle cx="12" cy="12" r="1.7" />
        <circle cx="18.5" cy="12" r="1.7" />
      </svg>
    </button>
  )
}
