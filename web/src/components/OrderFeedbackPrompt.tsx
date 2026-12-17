import { useEffect, useId, useState } from 'react'
import type { Order } from '../types'
import OrderRating from './OrderRating'

const DISMISSED_KEY = 'planb_feedback_dismissed'
const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000
const KEEP_DISMISSED = 50

function readDismissed(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function latestDelivery(orders: Order[]) {
  let latest: Order | undefined
  for (const order of orders) {
    if (order.status !== 'done' || !order.deliveredAt) continue
    if (!latest?.deliveredAt || order.deliveredAt > latest.deliveredAt) latest = order
  }
  return latest
}

/** Invite feedback on the latest delivery. Older orders stay available in order history. */
export default function OrderFeedbackPrompt({ orders, send }: {
  orders: Order[]
  send: (order: Order, payload: { rating: number; review: string }) => Promise<Order>
}) {
  const title = useId()
  const [dismissed, setDismissed] = useState(readDismissed)
  const [submittedId, setSubmittedId] = useState('')
  const [validAfter, setValidAfter] = useState(() => Date.now() - FEEDBACK_WINDOW_MS)
  const latest = latestDelivery(orders)
  const deliveredAt = latest?.deliveredAt

  useEffect(() => {
    const syncDismissed = (event: StorageEvent) => {
      if (event.key === DISMISSED_KEY) setDismissed(readDismissed())
    }
    window.addEventListener('storage', syncDismissed)
    return () => window.removeEventListener('storage', syncDismissed)
  }, [])

  useEffect(() => {
    if (!deliveredAt) return
    const expiresAt = Date.parse(deliveredAt) + FEEDBACK_WINDOW_MS
    const timer = window.setTimeout(
      () => setValidAfter(Date.now() - FEEDBACK_WINDOW_MS),
      Math.max(0, expiresAt - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [deliveredAt])

  if (!latest || !deliveredAt || !(Date.parse(deliveredAt) > validAfter)) return null
  if (latest.id === submittedId) {
    return <p className="feedback-prompt feedback-prompt-thanks" role="status">ممنون! نظرت ثبت شد.</p>
  }
  if (latest.rating || dismissed.includes(latest.id)) return null

  function dismiss(id: string) {
    const next = [id, ...new Set([...dismissed, ...readDismissed()])].slice(0, KEEP_DISMISSED)
    setDismissed(next)
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    } catch {
      // The prompt stays dismissed for this visit if storage is unavailable.
    }
  }

  return (
    <section className="feedback-prompt" aria-labelledby={title}>
      <div className="feedback-prompt-header">
        <h2 id={title}>سفارشت تحویل شد</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => dismiss(latest.id)}>فعلاً نه</button>
      </div>
      <OrderRating
        key={latest.id}
        order={latest}
        send={async (payload) => {
          const saved = await send(latest, payload)
          setSubmittedId(latest.id)
          return saved
        }}
      />
    </section>
  )
}
