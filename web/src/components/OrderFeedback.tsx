import { useCallback, useState } from 'react'
import { fetchFeedback, type FeedbackEntry, type FeedbackSummary } from '../api'
import { usePagedList } from '../usePaging'
import { formatDate, formatPrice, formatTime } from '../utils'

const fa = (n: number) => n.toLocaleString('fa-IR')
const entryKey = (f: FeedbackEntry) => f.orderId

/** The filters over the list: all, one or two stars, those with a comment, then each number of stars. */
const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'همه' },
  { value: 'low', label: 'کم (۱ و ۲ ستاره)' },
  { value: 'comment', label: 'با متن' },
  { value: '5', label: '۵ ستاره' },
  { value: '4', label: '۴ ستاره' },
  { value: '3', label: '۳ ستاره' },
  { value: '2', label: '۲ ستاره' },
  { value: '1', label: '۱ ستاره' },
]

/** Five stars, as many lit as the rating. */
export function Stars({ rating }: { rating: number }) {
  return (
    <span className="feedback-stars" role="img" aria-label={`${fa(rating)} ستاره از ۵`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= rating ? 'on' : ''} aria-hidden>
          ★
        </span>
      ))}
    </span>
  )
}

/**
 * The customers' feedback in the panel's orders section (product owner, 2026-11-25): what the stars come to (how
 * many, the average, how many of each), and every rating, newest first, with its comment, who gave it and what
 * they had ordered. The stars are given by customers on their served orders (members on their profile, guests
 * under "my orders" on the menu).
 */
export default function OrderFeedback() {
  const [stars, setStars] = useState('')
  const [summary, setSummary] = useState<FeedbackSummary | null>(null)
  const read = useCallback(
    (offset: number, count: number) =>
      fetchFeedback(stars, { offset, count }).then((d) => {
        setSummary(d.summary)
        return { items: d.feedback, hasMore: d.hasMore }
      }),
    [stars],
  )
  const { items, hasMore, loading, error, reload, endRef } = usePagedList(read, entryKey)
  const most = summary ? Math.max(1, ...Object.values(summary.byStars)) : 1

  return (
    <div className="feedback">
      {summary && summary.count > 0 && (
        <section className="feedback-summary" aria-label="خلاصهٔ امتیازها">
          <div className="feedback-average">
            <strong>{summary.average !== null ? summary.average.toLocaleString('fa-IR') : '—'}</strong>
            <Stars rating={Math.round(summary.average ?? 0)} />
            <small>
              {fa(summary.count)} امتیاز، {fa(summary.withComment)} با متن
            </small>
          </div>
          <div className="feedback-bars">
            {([5, 4, 3, 2, 1] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={`feedback-bar${stars === String(n) ? ' active' : ''}`}
                onClick={() => setStars(stars === String(n) ? '' : String(n))}
                aria-label={`${fa(n)} ستاره: ${fa(summary.byStars[n])}`}
              >
                <span>{fa(n)} ★</span>
                <i>
                  <b style={{ width: `${(summary.byStars[n] / most) * 100}%` }} />
                </i>
                <small>{fa(summary.byStars[n])}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="toolbar">
        <select value={stars} onChange={(e) => setStars(e.target.value)} aria-label="نمایش">
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <button className="btn btn-ghost btn-sm" type="button" onClick={reload}>
          تازه‌سازی
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : items.length === 0 ? (
        <p className="empty">{summary?.count ? 'بازخوردی با این فیلتر نیست.' : 'هنوز مشتری‌ای به سفارشش امتیاز نداده.'}</p>
      ) : (
        <div className="feedback-list">
          {items.map((f) => (
            <article key={f.orderId} className={`feedback-card${f.rating <= 2 ? ' low' : ''}`}>
              <header>
                <Stars rating={f.rating} />
                {/* Pieces side by side, not joined by "·", which beside Persian digits reads as a zero. */}
                <span className="feedback-when">
                  <span>{formatDate(f.reviewedAt)}</span>
                  <span>{formatTime(f.reviewedAt)}</span>
                </span>
              </header>
              {f.review ? <p className="feedback-text">{f.review}</p> : <p className="feedback-text none">بدون متن</p>}
              <footer>
                <span className={`order-customer${f.customerName ? '' : ' anonymous'}`}>
                  {f.customerName || 'ناشناس'}
                  <span className="order-guest"> ({f.member ? 'عضو' : 'مهمان'})</span>
                </span>
                <span className="feedback-order">
                  {f.seat ? <span>صندلی {fa(f.seat)}</span> : null}
                  <span>{f.items.map((it) => `${it.name}${it.qty > 1 ? ` ${fa(it.qty)} عدد` : ''}`).join('، ')}</span>
                  <span>{formatPrice(f.total)}</span>
                </span>
              </footer>
            </article>
          ))}
          {hasMore && <div ref={endRef} className="list-end" aria-hidden />}
        </div>
      )}
    </div>
  )
}
