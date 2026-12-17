import { useState } from 'react'
import type { Order } from '../types'

/**
 * A customer's stars and comment on one of their served orders, under "my orders" on the menu (product owner,
 * 2026-11-25): what the café sees in its feedback list. Five stars to tap, a comment if they like, sent with `send`
 * (a member's or a guest's way to the server); once given, the stars as given and a way to change them.
 */
export default function OrderRating({
  order,
  send,
}: {
  order: Order
  send: (payload: { rating: number; review: string }) => Promise<Order>
}) {
  const [editing, setEditing] = useState(false)
  const [rating, setRating] = useState(order.rating || 0)
  const [review, setReview] = useState(order.review || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [thanks, setThanks] = useState(false)

  if (order.rating && !editing) {
    return (
      <div className="order-rate given">
        <span className="profile-order-stars saved" role="img" aria-label={`امتیاز تو: ${order.rating.toLocaleString('fa-IR')} از ۵`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n} className={`profile-star${n <= (order.rating || 0) ? ' on' : ''}`} aria-hidden>
              ★
            </span>
          ))}
        </span>
        {thanks ? (
          <span className="order-rate-thanks" role="status">
            ممنون از نظرت!
          </span>
        ) : null}
        {order.status === 'done' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setRating(order.rating || 0)
              setReview(order.review || '')
              setEditing(true)
            }}
          >
            تغییر امتیاز
          </button>
        )}
        {order.review && <p className="profile-order-review-text">{order.review}</p>}
      </div>
    )
  }

  async function submit() {
    if (rating < 1) return
    setBusy(true)
    setError('')
    try {
      await send({ rating, review: review.trim() })
      setEditing(false)
      setThanks(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت نشد؛ دوباره امتحان کن')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="order-rate">
      <p>از این سفارش راضی بودی؟</p>
      <div className="profile-order-stars" role="group" aria-label="امتیاز">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={`profile-star${rating >= n ? ' on' : ''}`}
            aria-label={`${n.toLocaleString('fa-IR')} ستاره`}
            aria-pressed={rating === n}
            disabled={busy}
            onClick={() => setRating(n)}
          >
            ★
          </button>
        ))}
      </div>
      {rating > 0 && (
        <>
          <textarea
            value={review}
            onChange={(e) => setReview(e.target.value)}
            maxLength={500}
            disabled={busy}
            rows={2}
            placeholder="اگر دوست داری، بنویس چطور بود (اختیاری)"
            aria-label="نظر درباره سفارش"
          />
          <div className="order-rate-actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={submit}>
              {busy ? '…' : 'ثبت امتیاز'}
            </button>
            {order.rating ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(false)}>
                انصراف
              </button>
            ) : null}
          </div>
        </>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  )
}
