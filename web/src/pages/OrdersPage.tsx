import { useCallback, useEffect, useRef, useState } from 'react'
import { usePagedList } from '../usePaging'
import { fetchMenu, fetchOrders, menuPhotoUrl, updateOrderNote, updateOrderPayment, updateOrderStatus } from '../api'
import type { Order, OrderStatus, PaymentType } from '../types'
import { formatDate, formatTime, PAYMENT_LABEL, STATUS_LABEL } from '../utils'
import { useAdminAccess } from '../components/AdminAccess'
import StaffOrderEditor from '../components/StaffOrderEditor'
import OrderFeedback, { Stars } from '../components/OrderFeedback'
import CafeIcon from '../components/CafeIcon'
import './CafePages.css'

type PaymentFilter = PaymentType | 'unrecorded' | ''
const paymentTypes = Object.keys(PAYMENT_LABEL) as PaymentType[]

function orderPayment(order: Order) {
  const { paymentType } = order
  return paymentType && paymentTypes.includes(paymentType) ? paymentType : 'unrecorded'
}

function PaymentTag({ order }: { order: Order }) {
  const payment = orderPayment(order)
  return (
    <span className="payment-tag" data-payment={payment}>
      {payment === 'unrecorded' ? 'ثبت‌نشده' : PAYMENT_LABEL[payment]}
    </span>
  )
}
const statuses: OrderStatus[] = ['new', 'preparing', 'ready', 'done', 'cancelled']
const filters = ['all', ...statuses] as const
const nextStatus: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  new: { status: 'preparing', label: 'شروع آماده‌سازی' },
  preparing: { status: 'ready', label: 'سفارش آماده است' },
  ready: { status: 'done', label: 'تحویل به مشتری' },
}
const orderKey = (order: Order) => order.id
const amount = (value: number) => value.toLocaleString('fa-IR')
const customer = (order: Order) => order.customerName || (order.placedBy === 'staff' ? 'مشتری حضوری' : 'ناشناس')

function Price({ value }: { value: number }) {
  return (
    <span className="price">
      {amount(value)} <small>تومان</small>
    </span>
  )
}

function Status({ order }: { order: Order }) {
  return <span className={'status ' + order.status}>{STATUS_LABEL[order.status]}</span>
}

function Invoice({ order, photos }: { order: Order; photos: Record<string, string> }) {
  const subtotal = order.subtotal ?? order.items.reduce((sum, item) => sum + (item.lineTotal ?? item.qty * item.price), 0)
  const discount = order.discountAmount || 0
  const source = order.discountCode ? 'کد ' + order.discountCode : order.discountBy === 'staff' ? 'کافه' : ''
  return (
    <>
      <div className="lines">
        {order.items.map((item) => (
          <div className="line" key={item.id + item.name}>
            {photos[item.id] ? <img src={photos[item.id]} alt="" /> : <CafeIcon name="cup" />}
            <div>
              <strong>{item.name}</strong>
              <small>
                {amount(item.qty)} × {amount(item.price)}
              </small>
            </div>
            <Price value={item.lineTotal ?? item.qty * item.price} />
          </div>
        ))}
        {discount > 0 && (
          <>
            <div className="between">
              قیمت اصلی<s>{amount(subtotal)}</s>
            </div>
            <div className="between">
              تخفیف {source}
              <span>−{amount(discount)}</span>
            </div>
          </>
        )}
      </div>
      {order.note && (
        <div className="note">
          <CafeIcon name="note" />
          {order.note}
        </div>
      )}
      <div className="between total">
        {order.splitTicket ? 'سهم این بخش' : discount ? 'قابل پرداخت' : 'جمع سفارش'}
        <Price value={order.total} />
      </div>
      {order.rating ? (
        <div className="order-rating">
          <Stars rating={order.rating} />
          {order.review && <span>«{order.review}»</span>}
        </div>
      ) : null}
    </>
  )
}

export default function OrdersPage() {
  const { can, staff } = useAdminAccess()
  const limit = staff?.access?.days
  const editable = can('orders.edit')
  const [feedback, setFeedback] = useState(false)
  const [dateFilter, setDateFilter] = useState(limit === 1 ? '' : 'today')
  const [specificDate, setSpecificDate] = useState('')
  const [paymentType, setPaymentType] = useState<PaymentFilter>('')
  const day = dateFilter === 'specific'
    ? specificDate || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' })
    : dateFilter
  const [status, setStatus] = useState<OrderStatus | 'all'>('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string>()
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 900px)').matches)
  const [opened, setOpened] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [editor, setEditor] = useState<Order | 'new' | null>(null)
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ id: string; text: string; failed: boolean }>()

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const screen = window.matchMedia('(max-width: 900px)')
    const resize = () => {
      setMobile(screen.matches)
      setOpened(false)
    }
    screen.addEventListener('change', resize)
    return () => screen.removeEventListener('change', resize)
  }, [])

  useEffect(() => {
    fetchMenu()
      .then(({ menu }) => {
        const urls: Record<string, string> = {}
        for (const item of menu) if (item.photo) urls[item.id] = menuPhotoUrl(item.photo)
        setPhotos(urls)
      })
      .catch(() => setPhotos({}))
  }, [])

  const readOrders = useCallback(
    async (offset: number, count: number) => {
      const result = await fetchOrders({ day, status, search, paymentType }, { offset, count })
      return { items: result.orders, hasMore: Boolean(result.hasMore), meta: result.counts }
    },
    [day, status, search, paymentType],
  )
  const {
    items: orders,
    meta: counts,
    hasMore,
    loading,
    error,
    reload,
    endRef,
    setItems,
  } = usePagedList(readOrders, orderKey)

  const currentReload = useRef(reload)
  useEffect(() => {
    currentReload.current = reload
  }, [reload])

  useEffect(() => {
    if (feedback) return
    const timer = window.setInterval(reload, 5000)
    return () => window.clearInterval(timer)
  }, [reload, feedback])

  const selectedOrder = orders.find((order) => order.id === selected)
  const order = mobile ? selectedOrder : selectedOrder || orders[0]
  // Keep the open invoice stable when polling inserts newer orders above it.
  if (!mobile && !loading && order && !selectedOrder) setSelected(order.id)
  if (opened && !selectedOrder) setOpened(false)
  const showDialog = mobile && opened && Boolean(selectedOrder) && !editor && !loading
  useEffect(() => {
    if (showDialog) dialog.current?.showModal()
  }, [showDialog])

  useEffect(() => {
    if (!notice || notice.failed) return
    const timeout = window.setTimeout(() => setNotice(undefined), 3000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  async function save(id: string, change: () => Promise<{ order: Order }>, message: string, clearNote = false) {
    setSaving(true)
    setNotice(undefined)
    try {
      const { order: updated } = await change()
      setItems((list) => list.map((row) => (row.id === id ? { ...row, ...updated } : row)))
      if (clearNote) {
        setDrafts((previous) => {
          const remaining = { ...previous }
          delete remaining[id]
          return remaining
        })
      }
      await currentReload.current()
      setNotice({ id, text: message, failed: false })
    } catch (e) {
      setNotice({ id, text: e instanceof Error ? e.message : 'ذخیره ناموفق بود', failed: true })
    } finally {
      setSaving(false)
    }
  }

  function saveNote(id: string, value: string) {
    save(id, () => updateOrderNote(id, value), 'یادداشت ذخیره شد', true)
  }

  function changeStatus(id: string, next: OrderStatus) {
    save(id, () => updateOrderStatus(id, next), 'وضعیت سفارش تغییر کرد')
  }

  function details(o: Order) {
    const mixed = new Set(o.items.map((item) => item.department ?? 'bar')).size > 1
    const ticketLocked = o.splitTicket && o.status === 'cancelled'
    const next = ticketLocked ? undefined : nextStatus[o.status]
    const hasReadyTicket = Object.values(o.tickets ?? {}).some((ticket) => ['ready', 'done'].includes(ticket.status))
    const cancelAllowed = !o.splitTicket && ((!['ready', 'done'].includes(o.status) && !hasReadyTicket) || can('orders.cancelReady'))
    const payment = orderPayment(o)
    return (
      <>
        <div className="between detailHeader">
          <div>
            <h2>
              سفارش <bdi dir="ltr">{o.id.slice(0, 8)}</bdi>
            </h2>
            <small>
              {customer(o)} · {o.seat ? 'صندلی ' + amount(o.seat) : 'بدون صندلی'} · {formatTime(o.createdAt)}
            </small>
            {o.placedBy === 'staff' ? (
              <small>ثبت در کافه {o.placedByName}</small>
            ) : (
              !o.userId && !o.profileId && <small>مهمان</small>
            )}
            {o.editedAt && (
              <small>
                {o.editedBy === 'staff' ? 'ویرایش کافه' : 'ویرایش مشتری'} · {formatTime(o.editedAt)}
              </small>
            )}
            {o.cancelledBy === 'customer' && <small>لغو توسط مشتری</small>}
            {o.paymentTypeDefaulted && <small>روش پرداخت پیش‌فرض: کارت‌خوان</small>}
          </div>
          <div className="flex">
            <Status order={o} />
            {mobile && (
              <button className="circle" aria-label="بستن" onClick={() => setOpened(false)}>
                <CafeIcon name="close" />
              </button>
            )}
          </div>
        </div>
        {mixed && (
          <p className="order-departments">
            کافی‌شاپ و بار · {STATUS_LABEL[o.tickets?.bar?.status ?? o.status]}
            {' / '}آشپزخانه و غذا · {STATUS_LABEL[o.tickets?.kitchen?.status ?? o.status]}
          </p>
        )}
        <Invoice order={o} photos={photos} />
        {editable && (
          <>
            {can('orders.payment') && (
            <div className="formGroup">
              <div className="label">{o.splitTicket ? 'روش پرداخت کل سفارش' : 'روش پرداخت'}</div>
              <div className="payment">
                {paymentTypes.map((method) => (
                  <button
                    key={method}
                    disabled={saving}
                    aria-pressed={payment === method}
                    className={payment === method ? 'active' : ''}
                    onClick={() => save(o.id, () => updateOrderPayment(o.id, method), 'روش پرداخت ثبت شد')}
                  >
                    <CafeIcon name={method === 'unpaid' ? 'receipt' : method} />
                    {PAYMENT_LABEL[method]}
                  </button>
                ))}
              </div>
            </div>
            )}
            <div className="formGroup">
              <div className="between">
                <label className="label" htmlFor="staff-note">
                  یادداشت کافه
                </label>
                <button
                  className="save"
                  disabled={saving || drafts[o.id] === undefined}
                  onClick={() => saveNote(o.id, drafts[o.id])}
                >
                  <CafeIcon name="done" />
                  ذخیره یادداشت
                </button>
              </div>
              <textarea
                id="staff-note"
                maxLength={500}
                rows={2}
                disabled={saving}
                placeholder="یادداشت برای همکاران…"
                value={drafts[o.id] ?? o.adminNote ?? ''}
                onChange={(event) => setDrafts({ ...drafts, [o.id]: event.target.value })}
              />
            </div>
            {notice?.id === o.id && (
              <p className={notice.failed ? 'error-text' : 'saved'} role="status">
                {notice.text}
              </p>
            )}
            <div className="actions">
              {next && (
                <button className="action dark" disabled={saving} onClick={() => changeStatus(o.id, next.status)}>
                  {next.label}
                  <CafeIcon name="arrow" />
                </button>
              )}
              <select
                disabled={saving || ticketLocked}
                aria-label="تغییر وضعیت سفارش"
                value=""
                onChange={(event) => changeStatus(o.id, event.target.value as OrderStatus)}
              >
                <option value="" disabled>
                  تغییر وضعیت
                </option>
                {statuses.map((value) => (
                  <option
                    key={value}
                    value={value}
                    disabled={o.status === value || (value === 'cancelled' && !cancelAllowed)}
                  >
                    {STATUS_LABEL[value]}
                  </option>
                ))}
              </select>
            </div>
            {!o.splitTicket && (o.status === 'new' || (!mixed && o.status === 'preparing')) && (
              <button className="edit-order" disabled={saving} onClick={() => setEditor(o)}>
                ویرایش و تخفیف
              </button>
            )}
          </>
        )}
      </>
    )
  }

  return (
    <>
      <div className="cafe-view">
        <div className="between orderHead">
          <div className="flex">
            <h1>{feedback ? 'بازخوردها' : 'سفارش‌ها'}</h1>
            <button className="tab-link" onClick={() => setFeedback(!feedback)}>
              {feedback ? 'سفارش‌ها' : 'بازخوردها'}
            </button>
          </div>
          {!feedback && editable && (
            <button className="action primary" onClick={() => setEditor('new')}>
              <CafeIcon name="plus" />
              سفارش جدید
            </button>
          )}
        </div>
        {!feedback && (
          <>
            {error && (
              <p role="alert" className="error-text">
                {error}
              </p>
            )}
            <div className="board">
              <section className="panel">
                <div className="listHeader between">
                  <label className="field">
                    <CafeIcon name="search" />
                    <input
                      type="search"
                      aria-label="جست‌وجوی سفارش‌ها"
                      placeholder="نام، صندلی یا کد…"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                  <button className="circle" aria-label="تازه‌سازی" onClick={reload}>
                    <CafeIcon name="refresh" />
                  </button>
                </div>
                <div className="order-filter-fields">
                  <div>
                    <label htmlFor="orders-day">روز سفارش</label>
                    <select id="orders-day" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}>
                      {limit === 1 ? <option value="">امروز و سفارش‌های باز دیروز</option> : <>
                      <option value="today">امروز</option>
                      <option value="yesterday">دیروز</option>
                      <option value="last-7">۷ روز اخیر</option>
                      {limit !== 7 && <option value="last-30">۳۰ روز اخیر</option>}
                      {!limit && <option value="">همه روزها</option>}
                      <option value="specific">تاریخ مشخص</option>
                      </>}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="orders-payment">روش پرداخت</label>
                    <select
                      id="orders-payment"
                      value={paymentType}
                      onChange={(event) => setPaymentType(event.target.value as PaymentFilter)}
                    >
                      <option value="">همه روش‌ها</option>
                      {paymentTypes.map((method) => (
                        <option key={method} value={method}>{PAYMENT_LABEL[method]}</option>
                      ))}
                      <option value="unrecorded">ثبت‌نشده</option>
                    </select>
                  </div>
                  {dateFilter === 'specific' && (
                    <div>
                      <label htmlFor="orders-date">تاریخ میلادی</label>
                      <input
                        id="orders-date"
                        type="date"
                        value={day}
                        onChange={(event) => setSpecificDate(event.target.value)}
                      />
                    </div>
                  )}
                </div>
                <nav className="filters" aria-label="وضعیت سفارش">
                  {filters.map((key) => (
                    <button
                      key={key}
                      className={key === status ? 'active' : ''}
                      aria-pressed={key === status}
                      onClick={() => setStatus(key)}
                    >
                      {key === 'all' ? 'همه' : STATUS_LABEL[key]}
                      {counts && <span className="count">{amount(counts[key])}</span>}
                    </button>
                  ))}
                </nav>
                {loading ? (
                  <p className="empty">در حال بارگذاری…</p>
                ) : orders.length === 0 ? (
                  <p className="empty">سفارشی پیدا نشد.</p>
                ) : (
                  orders.map((o) => (
                    <button
                      className={'order' + (order?.id === o.id ? ' selected' : '')}
                      key={o.id}
                      onClick={() => {
                        setSelected(o.id)
                        setOpened(mobile)
                      }}
                    >
                      <span className="seatNum">
                        {o.seat ? (
                          <>
                            <small>صندلی</small>
                            {amount(o.seat)}
                          </>
                        ) : (
                          <CafeIcon name="receipt" />
                        )}
                      </span>
                      <span className="info">
                        <span className="orderTitle">
                          {customer(o)}
                          <small>{formatTime(o.createdAt)}</small>
                        </span>
                        <small>{o.items.map((item) => amount(item.qty) + ' ' + item.name).join('، ')}</small>
                        <span className="order-meta">
                          <PaymentTag order={o} />
                          {day !== 'today' && <small>{formatDate(o.createdAt)}</small>}
                        </span>
                      </span>
                      <Status order={o} />
                      <Price value={o.total} />
                      <CafeIcon name="arrow" />
                    </button>
                  ))
                )}
                {hasMore && !loading && <div ref={endRef} className="list-end" aria-hidden />}
              </section>
              {!mobile && !loading && order && (
                <aside key={order.id} className="panel detail">
                  {details(order)}
                </aside>
              )}
              {showDialog && order && (
                <dialog
                  className="panel detail"
                  aria-label="جزئیات سفارش"
                  ref={dialog}
                  onCancel={() => setOpened(false)}
                  onClick={(e) => {
                    if (e.target === e.currentTarget && e.clientY < e.currentTarget.getBoundingClientRect().top)
                      setOpened(false)
                  }}
                >
                  <div>{details(order)}</div>
                </dialog>
              )}
            </div>
          </>
        )}
      </div>
      {feedback && <OrderFeedback />}
      {editor && (
        <StaffOrderEditor
          order={editor === 'new' ? undefined : editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            reload()
          }}
        />
      )}
    </>
  )
}
