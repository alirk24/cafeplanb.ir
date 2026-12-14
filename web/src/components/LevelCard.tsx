import { useState } from 'react'
import { createPortal } from 'react-dom'
import { TIERS, tierOf } from '../tiers'

const count = (n: number) => n.toLocaleString('fa-IR')

/**
 * The member's level on their profile (product owner, 2026-11-24): the badge of the level their XP has reached,
 * its name, their XP and how far to the next level; "سطوح عضویت" opens every level with the points it starts at,
 * those reached marked and the rest still locked.
 */
export default function LevelCard({ xp }: { xp: number }) {
  const [open, setOpen] = useState(false)
  const { tier, next, toNext, progress } = tierOf(xp)

  return (
    <section className="level-card" aria-labelledby="level-card-title">
      <img className="level-badge" src={tier.badge} alt="" width={72} height={72} />
      <div className="level-body">
        <p className="level-kicker">سطح تو</p>
        <h3 id="level-card-title">{tier.name}</h3>
        {/* In Persian words with a comma: a Latin "XP" turned the line's order around, and "·" beside "۰" read
            as another zero. */}
        <p className="level-xp">
          {count(xp)} امتیاز{next ? `، ${count(toNext)} امتیاز دیگر تا «${next.name}»` : '، بالاترین سطح'}
        </p>
        <div
          className="level-progress"
          role="progressbar"
          aria-label={next ? `پیشرفت تا ${next.name}` : 'بالاترین سطح'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <span style={{ width: `${Math.max(2, progress * 100).toFixed(1)}%` }} />
        </div>
      </div>
      <button type="button" className="btn btn-ghost btn-sm level-all" onClick={() => setOpen(true)}>
        سطوح عضویت
      </button>

      {open &&
        createPortal(
          <>
            <div className="sheet-backdrop" onClick={() => setOpen(false)} />
            <div className="sheet levels-sheet" role="dialog" aria-modal aria-labelledby="levels-title">
              <h2 id="levels-title">سطوح عضویت</h2>
              <ol className="levels-list">
                {TIERS.map((t) => {
                  const reached = xp >= t.min
                  const current = t.level === tier.level
                  return (
                    <li key={t.level} className={`levels-row${current ? ' current' : ''}${reached ? '' : ' locked'}`}>
                      <img src={t.badge} alt="" width={52} height={52} loading="lazy" />
                      <span className="levels-name">
                        <strong>{t.name}</strong>
                        <span>از {count(t.min)} امتیاز</span>
                      </span>
                      <span className="levels-state">{current ? 'سطح فعلی' : reached ? 'رسیده‌ای' : 'قفل'}</span>
                    </li>
                  )
                })}
              </ol>
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                بستن
              </button>
            </div>
          </>,
          document.body,
        )}
    </section>
  )
}
