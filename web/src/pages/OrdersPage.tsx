import { useCallback, useEffect, useState } from 'react'
import { usePagedList } from '../usePaging'
import { fetchOrders, updateOrderNote, updateOrderPayment, updateOrderStatus } from '../api'
import type { Order, OrderStatus } from '../types'
import { formatPrice, formatTime, STATUS_LABEL } from '../utils'
import { useAdminAccess } from '../components/AdminAccess'
import StaffOrderEditor from '../components/StaffOrderEditor'
import OrderFeedback, { Stars } from '../components/OrderFeedback'

/** The states in which the staff may change an order's items and discount (the server checks the same). */
const EDITABLE: OrderStatus[] = ['new', 'preparing']

/** Every status an order can be given by hand, in the order it passes through them. */
const ALL_STATUSES: OrderStatus[] = ['new', 'preparing', 'ready', 'done', 'cancelled']

const NEXT: Partial<Record<OrderStatus, OrderStatus>> = {
  new: 'preparing',
  preparing: 'ready',
  ready: 'done',
}

const orderKey = (o: Order) => o.id

/** How an order can be paid. Default is pos (دستگاه pos). */
const PAYMENT_TYPES: { value: 'pos' | 'cash' | 'card'; label: string }[] = [
  { value: 'pos', label: 'دستگاه pos' },
  { value: 'cash', label: 'نقدی' },
  { value: 'card', label: 'کارت به کارت' },
]

const amount = (n: number) => new Intl.NumberFormat('fa-IR').format(n)

/**
 * An order as an invoice (product owner, 2026-11-24): each item with its quantity, unit price and line total in
 * columns; then, for a discounted order, the price before the discount (struck through) and the discount; and
 * what is paid. Amounts are in toman, said once in the heading and on the last line.
 */
function OrderInvoice({ order }: { order: Order }) {
  // Orders keep each line's total; one from before that is worked out the same way.
  const lineTotal = (it: Order['items'][number]) => it.lineTotal ?? it.price * it.qty
  const subtotal = order.subtotal ?? order.items.reduce((sum, it) => sum + lineTotal(it), 0)
  const off = order.discountAmount || 0
  const source = order.discountCode ? ` (کد ${order.discountCode})` : order.discountBy === 'staff' ? ' (کافه)' : ''
  return (
    <div className="order-invoice">
      <div className="invoice-line invoice-head" aria-hidden>
        <span>آیتم</span>
        <span>تعداد × فی</span>
        <span>مبلغ (تومان)</span>
      </div>
      {order.items.map((it) => (
        <div key={it.id + it.name} className="invoice-line">
          <span className="invoice-name">{it.name}</span>
          <span className="invoice-qty">
            {amount(it.qty)} × {amount(it.price)}
          </span>
          <span className="invoice-sum">{amount(lineTotal(it))}</span>
        </div>
      ))}
      {off > 0 && (
        <>
          <div className="invoice-row">
            <span>قیمت اصلی</span>
            <s aria-label={`قیمت اصلی ${amount(subtotal)} تومان`}>{amount(subtotal)}</s>
          </div>
          <div className="invoice-row invoice-discount">
            <span>تخفیف{source}</span>
            <span>−{amount(off)}</span>
          </div>
        </>
      )}
      <div className="invoice-row invoice-total">
        <span>{off > 0 ? 'قابل پرداخت' : 'جمع'}</span>
        <strong>{formatPrice(order.total)}</strong>
      </div>
    </div>
  )
}

export default function OrdersPage() {
  // An accountant sees orders without changing them; cancelling a ready order is the manager's (staff.js).
  const { can } = useAdminAccess()
  // The orders themselves, or the customers' feedback on them (2026-11-25).
  const [tab, setTab] = useState<'orders' | 'feedback'>('orders')
  const [day, setDay] = useState('today')
  const [status, setStatus] = useState('all')
  // The order whose items and discount are being changed, in a sheet over the list.
  const [editing, setEditing] = useState<Order | null>(null)
  // Admin notes being edited: orderId -> note text (unsaved)
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({})
  // A new order being placed by the staff, in the same sheet.
  const [creating, setCreating] = useState(false)
  // The orders for the chosen day and status, a page at a time as the list scrolls; another choice starts again
  // from its first page.
  const readOrders = useCallback(
    (offset: number, count: number) =>
      fetchOrders({ day, status }, { offset, count }).then((d) => ({ items: d.orders, hasMore: Boolean(d.hasMore) })),
    [day, status],
  )
  const { items: orders, hasMore, loading, error, setError, reload: load, endRef } = usePagedList(readOrders, orderKey)

  // New orders keep arriving: every row on screen is re-read every few seconds (while the orders are shown).
  useEffect(() => {
    if (tab !== 'orders') return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [load, tab])

  async function setStatusOf(id: string, next: OrderStatus) {
    try {
      await updateOrderStatus(id, next)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'به‌روزرسانی ناموفق')

  }
  }
  /** The staff add or change their own note on an order, separate from the customer's note. */
  async function setAdminNoteOf(id: string, note: string) {
    try {
      await updateOrderNote(id, note)
      setAdminNotes((prev) => ({ ...prev, [id]: note }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموق بود')
    }
  }

  /** The staff change how an order was paid. */
  async function setPaymentTypeOf(id: string, paymentType: 'pos' | 'cash' | 'card') {
    try {
      await updateOrderPayment(id, paymentType)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'به‌روزرسانی ناموفق بود')
    }
  }

  const tabs = (
    <div className="cats admin-menu-cats" role="tablist">
      {(
        [
          ['orders', 'سفارش‌ها'],
          ['feedback', 'بازخوردها'],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          className={`cat-btn${tab === key ? ' active' : ''}`}
          onClick={() => setTab(key)}
        >
          {label}
        </button>
      ))}
    </div>
  )
  if (tab === 'feedback') {
    return (
      <div>
        {tabs}
        <OrderFeedback />
      </div>
    )
  }

  return (
    <div>
      {tabs}
      <div className="toolbar">
        <select value={day} onChange={(e) => setDay(e.target.value)}>
          <option value="today">امروز</option>
          <option value="">همه روزها</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">همه وضعیت‌ها</option>
          <option value="new">جدید</option>
          <option value="preparing">آماده‌سازی</option>
          <option value="ready">آماده</option>
          <option value="done">تحویل‌شده</option>
          <option value="cancelled">لغو</option>
        </select>
        <button className="btn btn-ghost btn-sm" type="button" onClick={load}>
          تازه‌سازی
        </button>
        {can('orders.edit') && (
          <button className="btn btn-primary btn-sm orders-add" type="button" onClick={() => setCreating(true)}>
            + اضافه کردن سفارش
          </button>
        )}
      </div>

      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : orders.length === 0 ? (
        <p className="empty">سفارشی نیست.</p>
      ) : (
        <div className="order-list">
          {orders.map((o) => (
            <article key={o.id} className="order-card">
              <header>
                <div>
                  {o.seat ? <strong>صندلی {o.seat}</strong> : null}
                  {/* Who ordered: a member by name, or the name a guest gave; "ناشناس" only for older guest orders. */}
                  <div className={`order-customer${o.customerName || o.placedBy === 'staff' ? '' : ' anonymous'}`}>
                    {o.customerName || (o.placedBy === 'staff' ? 'مشتری حضوری' : 'ناشناس')}
                    {o.customerName && !o.userId && !o.profileId && o.placedBy !== 'staff' ? <span className="order-guest"> · مهمان</span> : null}
                    {o.placedBy === 'staff' ? (
                      <span className="order-guest"> · ثبت در کافه{o.placedByName ? ` (${o.placedByName})` : ''}</span>
                    ) : null}
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--navy-muted)' }}>
                    {formatTime(o.createdAt)}
                    {/* Changed after it was placed: by the customer (until it was accepted) or by the staff. */}
                    {o.editedAt
                      ? ` · ${o.editedBy === 'staff' ? 'ویرایش کافه' : 'ویرایش‌شده'} ${formatTime(o.editedAt)}`
                      : ''}
                  </div>
                </div>
                <span className={`badge ${o.status}`}>
                  {STATUS_LABEL[o.status]}
                  {/* The customer took the order back before it was accepted. */}
                  {o.cancelledBy === 'customer' ? ' · توسط مشتری' : ''}
                </span>
              </header>
              <OrderInvoice order={o} />
              {/* The customer's own rating of it, once given. */}
              {o.rating ? (
                <div className="order-rating">
                  <Stars rating={o.rating} />
                  {o.review ? <span>«{o.review}»</span> : null}
                </div>
              ) : null}
              {o.note && (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.9rem', color: 'var(--navy-muted)' }}>
                  یادداشت: {o.note}
                </p>
              )}
              {can('orders.edit') && (
                <div className="admin-note">
                  <label>یادداشت کافه:</label>
                  <input
                    className="admin-note-input"
                    value={adminNotes[o.id] ?? (o.adminNote || '')}
                    onChange={(e) =>
                      setAdminNotes((prev) => ({ ...prev, [o.id]: e.target.value }))}
                  />
                  <button
                    className="btn btn-primary btn-sm"
                    type="button"
                    onClick={() =>
                      setAdminNoteOf(o.id, adminNotes[o.id] ?? (o.adminNote || ''))}
                    
                  >
                    ذخیره
                  </button>
                </div>
              )}
              {can('orders.edit') && (
                <div className="admin-note">
                  <label>نوع پرداخت:</label>
                  <select
                    value={o.paymentType || 'pos'}
                    onChange={(e) => setPaymentTypeOf(o.id, e.target.value as 'pos' | 'cash' | 'card')}
                    aria-label="تغییر نوع پرداخت"
                  >
                    {PAYMENT_TYPES.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="order-actions">
                {can('orders.edit') && NEXT[o.status] && (
                  <button
                    className="btn btn-primary btn-sm"
                    type="button"
                    onClick={() => setStatusOf(o.id, NEXT[o.status]!)}
                  >
                    {STATUS_LABEL[NEXT[o.status]!]}
                  </button>
                )}
                {/* Any status, by hand (product owner, 2026-11-29): back a step, or an order served or cancelled by
                    mistake opened again. The server follows it: served takes its ingredients, leaving served returns
                    them. Cancelling one that is ready or served stays with the manager. */}
                {can('orders.edit') && (
                  <label className="order-status-pick">
                    <span>وضعیت</span>
                    <select value={o.status} onChange={(e) => setStatusOf(o.id, e.target.value as OrderStatus)} aria-label="تغییر وضعیت سفارش">
                      {ALL_STATUSES.map((st) => (
                        <option
                          key={st}
                          value={st}
                          disabled={st === 'cancelled' && (o.status === 'ready' || o.status === 'done') && !can('orders.cancelReady')}
                        >
                          {STATUS_LABEL[st]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {can('orders.edit') && EDITABLE.includes(o.status) && (
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(o)}>
                    ویرایش و تخفیف
                  </button>
                )}
                {can('orders.edit') &&
                  o.status !== 'cancelled' &&
                  o.status !== 'done' &&
                  (o.status !== 'ready' || can('orders.cancelReady')) && (
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    onClick={() => setStatusOf(o.id, 'cancelled')}
                  >
                    لغو
                  </button>
                )}
              </div>
            </article>
          ))}
          {hasMore && <div ref={endRef} className="list-end" aria-hidden />}
        </div>
      )}

      {creating && (
        <StaffOrderEditor
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false)
            load()
          }}
        />
      )}
      {editing && (
        <StaffOrderEditor
          order={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}
