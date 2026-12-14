import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { fetchProjects } from '../api'
import { useSocialNotifications } from '../useSocialNotifications'
import { useFeatures } from '../useFeatures'
import type { User } from '../types'

/** How long the bar takes to fold into the menu button; the same as `--nav-fold` in App.css. */
const NAV_FOLD_MS = 320

type Props = {
  user: User
  onLogout: () => void
  onUserChange?: (user: User) => void
  inviteCount?: number
}

let cachedInviteCount = 0

export default function CommunityAppBar({
  user,
  inviteCount: inviteCountProp,
}: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  // The bar and the menu page's round button are one thing in two shapes. Arriving from that button the bar starts
  // folded (as the button) and opens out; tapping "menu" folds it back before the menu page takes over.
  const cameFromMenuButton = Boolean((location.state as { fromMenuButton?: boolean } | null)?.fromMenuButton)
  const [folded, setFolded] = useState(cameFromMenuButton)

  useEffect(() => {
    if (!cameFromMenuButton) return
    // One frame as the button, so the opening is drawn as a transition and not skipped.
    const frame = requestAnimationFrame(() => setFolded(false))
    return () => cancelAnimationFrame(frame)
  }, [cameFromMenuButton])

  function goToMenu() {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setFolded(true)
    window.setTimeout(() => navigate('/'), still ? 0 : NAV_FOLD_MS)
  }
  // Unread messages on the social tab and Doz games waiting for my move on the fun tab, both kept live.
  const { unread: socialUnread, dozTurns } = useSocialNotifications(
    true,
    `${user.id}:${location.pathname}`,
  )
  const [inviteCount, setInviteCount] = useState(
    typeof inviteCountProp === 'number' ? inviteCountProp : cachedInviteCount,
  )

  useEffect(() => {
    if (typeof inviteCountProp === 'number') {
      cachedInviteCount = inviteCountProp
      setInviteCount(inviteCountProp)
    }
  }, [inviteCountProp])

  // Skills and projects can be switched off in the admin panel; then their tab is not shown.
  const { skillsProjects } = useFeatures()

  useEffect(() => {
    if (!skillsProjects) return
    let alive = true
    fetchProjects()
      .catch(() => null)
      .then((projects) => {
        if (!alive || !projects) return
        const pending =
          projects.invited.filter(
            (i) => i.invite.status === 'pending' && i.invite.approved !== false,
          ).length + (projects.incomingRequests || []).length
        cachedInviteCount = pending
        setInviteCount(pending)
      })
    return () => {
      alive = false
    }
  }, [user.id, location.pathname, skillsProjects])

  const skillsActive =
    location.pathname.startsWith('/skills') || location.pathname.startsWith('/projects')

  return (
    <nav
      className={`community-bottomnav${folded ? ' folded' : ''}`}
      // How many tabs the bar holds, for its width and columns (App.css).
      style={{ '--nav-tabs': skillsProjects ? 5 : 4 } as CSSProperties}
      aria-label="ناوبری جامعه"
    >
      {/* Leaving for the menu is its own round button, apart from the tabs: a cross, since it closes this part
          of the app. The bar folds up into the round button the menu page has in its corner, then the menu opens. */}
      <a
        href="/"
        className="community-bottomnav-close"
        aria-label="بستن و رفتن به منو"
        onClick={(e) => {
          e.preventDefault()
          goToMenu()
        }}
      >
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
          <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" strokeLinecap="round" />
        </svg>
      </a>

      <div className="community-bottomnav-inner">
        <NavLink
          to="/social"
          aria-label={socialUnread > 0 ? `سوشال، ${socialUnread} پیام خوانده‌نشده` : 'سوشال'}
          className={({ isActive }) =>
            `community-bottomnav-item${isActive ? ' active' : ''}${socialUnread > 0 ? ' has-badge' : ''}`
          }
        >
          <span className="community-bottomnav-icon tab-chat" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path
                d="M12 4.4c4.5 0 8.1 2.95 8.1 6.6s-3.6 6.6-8.1 6.6c-.95 0-1.86-.13-2.7-.38L5.2 19.2l1.05-3.5C4.85 14.5 3.9 12.85 3.9 11c0-3.65 3.6-6.6 8.1-6.6z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          {socialUnread > 0 && <span className="community-bottomnav-dot" aria-hidden />}
        </NavLink>

        <NavLink
          to="/fun"
          className={({ isActive }) =>
            `community-bottomnav-item${isActive ? ' active' : ''}${dozTurns > 0 ? ' has-badge' : ''}`
          }
          aria-label={dozTurns > 0 ? `سرگرمی، نوبت تو در ${dozTurns} بازی دوز` : 'سرگرمی'}
        >
          <span className="community-bottomnav-icon tab-fun" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {/* A game controller. Its body fills when selected; the cross and the two buttons are drawn
                  separately so they stay visible on the fill. */}
              <path
                d="M7.5 6.5h9a5.5 5.5 0 010 11c-1.6 0-3-.7-4-1.8h-1c-1 1.1-2.4 1.8-4 1.8a5.5 5.5 0 010-11z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                className="community-bottomnav-detail"
                d="M7.5 10v4M5.5 12h4M15.3 10.8h.01M17.6 13.2h.01"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          {dozTurns > 0 && <span className="community-bottomnav-dot" aria-hidden />}
        </NavLink>

        {skillsProjects && (
        <NavLink
          to="/skills"
          aria-label={inviteCount > 0 ? `مهارت، ${inviteCount} دعوت` : 'مهارت'}
          className={() =>
            `community-bottomnav-item${skillsActive ? ' active' : ''}${inviteCount > 0 ? ' has-badge' : ''}`
          }
        >
          <span className="community-bottomnav-icon tab-skills" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {/* A dumbbell, for skills as strengths: two plates a side on a bar. The plates fill when selected. */}
              <path d="M8 12h8" strokeLinecap="round" />
              <rect x="5.2" y="6.8" width="2.8" height="10.4" rx="1.2" strokeLinejoin="round" />
              <rect x="16" y="6.8" width="2.8" height="10.4" rx="1.2" strokeLinejoin="round" />
              <rect x="2.2" y="9.3" width="3" height="5.4" rx="1.1" strokeLinejoin="round" />
              <rect x="18.8" y="9.3" width="3" height="5.4" rx="1.1" strokeLinejoin="round" />
            </svg>
          </span>
          {inviteCount > 0 && <span className="community-bottomnav-dot" aria-hidden />}
        </NavLink>
        )}

        {/* The leaderboard as a chart (product owner, 2026-11-24): between the games and the profile. */}
        <NavLink
          to="/leaderboard"
          aria-label="نمودار امتیازها"
          className={({ isActive }) => `community-bottomnav-item${isActive ? ' active' : ''}`}
        >
          <span className="community-bottomnav-icon tab-chart" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {/* Three bars of a chart, rising from a common base; they fill when selected. */}
              <rect x="4.2" y="11" width="3.8" height="8.5" rx="1.2" strokeLinejoin="round" />
              <rect x="10.1" y="5" width="3.8" height="14.5" rx="1.2" strokeLinejoin="round" />
              <rect x="16" y="8.5" width="3.8" height="11" rx="1.2" strokeLinejoin="round" />
            </svg>
          </span>
        </NavLink>

        <NavLink
          to="/profile"
          aria-label="پروفایل"
          className={({ isActive }) => `community-bottomnav-item${isActive ? ' active' : ''}`}
        >
          <span className="community-bottomnav-icon tab-profile" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="8" r="3.6" />
              <path d="M4.8 19.6c.9-3.4 3.8-5.4 7.2-5.4s6.3 2 7.2 5.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </NavLink>
      </div>
    </nav>
  )
}
