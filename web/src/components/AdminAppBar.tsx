type Section = { path: string; label: string }

type Props = {
  onLogout: () => void
  /** Every section of the panel, and the one on screen; picking one goes there. */
  sections: Section[]
  current: string
  onPick: (path: string) => void
  /** Who is signed in, with their role (shown at the top of the picker). */
  who?: string
}

/**
 * The staff pages' top row, floating like a chat's: no bar behind it, the café's "PLAN B" lettering (as on the
 * menu) in a capsule of the same glass as a chat's name capsule, logging out at one end, and at the other the
 * section picker. On a phone the picker is a round glass button with a list icon (there is no room beside the
 * capsule for a name); on a wider screen the section's name shows beside the icon. Either way, opening it lists
 * every section, with the browser's own list (a native select laid over the button).
 */
export default function AdminAppBar({ onLogout, sections, current, onPick, who }: Props) {
  const label = sections.find((s) => s.path === current)?.label ?? ''
  return (
    <header className="admin-appbar no-print">
      <div className="admin-appbar-inner">
        <label className="admin-appbar-sections">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 7h14M5 12h14M5 17h14" />
          </svg>
          <span className="admin-appbar-section-name">{label}</span>
          <select aria-label={`بخش پنل: ${label}`} value={current} onChange={(e) => onPick(e.target.value)}>
            {who && (
              <option value="" disabled>
                {who}
              </option>
            )}
            {sections.map((section) => (
              <option key={section.path} value={section.path}>
                {section.label}
              </option>
            ))}
          </select>
        </label>
        <div className="admin-appbar-logo">
          <picture>
            <source srcSet="/plan-b-dark.png" media="(prefers-color-scheme: dark)" />
            <img src="/plan-b-light.png" alt="پلن بی" />
          </picture>
        </div>
        <button type="button" className="admin-appbar-logout" onClick={onLogout}>
          خروج
        </button>
      </div>
    </header>
  )
}
