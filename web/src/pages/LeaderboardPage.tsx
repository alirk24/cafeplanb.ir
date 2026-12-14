import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { clearUserToken, fetchMe, getUserToken, keptAnswer, logoutUser } from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import Leaderboard from '../components/Leaderboard'
import type { User } from '../types'

/**
 * The "نمودار" tab (product owner, 2026-11-24): the leaderboard, as a chart, in its own tab between the games and
 * the profile. For signed-in members, like the other tabs; anyone else is sent to sign in.
 */
export default function LeaderboardPage() {
  // What an earlier tab already read is used for the first render, so this tab shows at once.
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))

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

  return (
    <div className="skills-page has-appbar leaderboard-page">
      <CommunityAppBar
        user={user}
        onLogout={async () => {
          await logoutUser()
          setUser(null)
        }}
        onUserChange={setUser}
      />
      <div className="app-shell skills-body">
        <h1 className="fun-title">جدول امتیاز</h1>
        <p className="leaderboard-intro">ده نفر اول، بر اساس امتیازی (XP) که تا حالا گرفته‌اند.</p>
        <Leaderboard />
      </div>
    </div>
  )
}
