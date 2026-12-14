import { useEffect, useState } from 'react'
import { fetchLeaderboard, type LeaderboardRow } from '../api'
import PresenceAvatar from './PresenceAvatar'
import { tierOf } from '../tiers'

const count = (n: number) => n.toLocaleString('fa-IR')
/** The first three places get a medal instead of their number. */
const MEDALS = ['🥇', '🥈', '🥉']
/** The shortest bar drawn, as a share of the longest, so a small score is still a visible bar. */
const MIN_BAR = 0.04

/**
 * The leaderboard as a chart (product owner, 2026-11-24): the ten members with the most XP, one horizontal bar
 * each, its length their XP against the leader's. One series, so one colour (the accent) and no legend; the
 * place, picture, name and value are text beside the bar, which is also what a screen reader reads (the bars are
 * hidden from it). The viewer's own row is marked, and when they are not among the ten, where they stand is
 * said under the chart.
 */
export default function Leaderboard() {
  const [top, setTop] = useState<LeaderboardRow[] | null>(null)
  const [me, setMe] = useState<{ rank: number | null; xp: number } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    fetchLeaderboard().then(
      (data) => {
        if (!live) return
        setTop(data.top)
        setMe(data.me)
      },
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [])

  if (failed) return <p className="error-text">جدول امتیاز خوانده نشد؛ کمی بعد دوباره سر بزن.</p>
  if (!top) return <p className="empty">در حال بارگذاری…</p>
  if (top.length === 0) return <p className="empty">هنوز کسی امتیازی ندارد.</p>

  const most = Math.max(...top.map((row) => row.xp), 1)
  const meInTop = top.some((row) => row.me)

  return (
    <>
      <ol className="xp-chart" aria-label="ده نفر اول بر اساس امتیاز">
        {top.map((row) => {
          const share = Math.max(MIN_BAR, row.xp / most)
          // Each member's level badge beside their name (tiers.ts), named for a screen reader.
          const { tier } = tierOf(row.xp)
          return (
            <li
              key={row.userId}
              className={`xp-chart-row${row.me ? ' me' : ''}`}
              title={`رتبه ${count(row.rank)} · ${row.name} · ${count(row.xp)} XP`}
            >
              <span className={`xp-chart-rank${row.rank <= 3 ? ' podium' : ''}`} aria-label={`رتبه ${count(row.rank)}`}>
                {MEDALS[row.rank - 1] ?? count(row.rank)}
              </span>
              <PresenceAvatar userId={row.userId} avatar={row.avatar} size="sm" />
              <span className="xp-chart-body">
                <span className="xp-chart-name">
                  <img className="xp-chart-badge" src={tier.badge} alt={tier.name} title={tier.name} width={22} height={22} />
                  {row.name}
                  {row.me && <span className="xp-chart-you"> (تو)</span>}
                </span>
                <span className="xp-chart-track" aria-hidden>
                  <span className="xp-chart-bar" style={{ width: `${(share * 100).toFixed(1)}%` }} />
                </span>
              </span>
              <span className="xp-chart-value">
                {count(row.xp)} <small>XP</small>
              </span>
            </li>
          )
        })}
      </ol>
      {me && !meInTop && (
        <p className="leaderboard-mine">
          {me.rank ? `رتبه‌ی تو: ${count(me.rank)} · ${count(me.xp)} XP` : 'هنوز امتیازی نداری؛ با دعوت دوستانت امتیاز بگیر.'}
        </p>
      )}
    </>
  )
}
