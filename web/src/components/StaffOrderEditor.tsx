import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { createStaffOrder, fetchAdminMenu, updateOrderContents, type StaffDiscount } from '../api'
import type { MenuItem, Order } from '../types'
import { formatPrice } from '../utils'

type Line = { id: string; name: string; price: number; qty: number }
/** keep: the order's campaign code stays; none: no discount; percent / amount: the staff's own. */
type DiscountMode = 'keep' | 'none' | 'percent' | 'amount'

/** Same rule as the server's: a percentage of the total or a fixed amount, never more than the total. */
function discountOf(type: 'percent' | 'amount' | undefined, value: number, total: number) {
  if (!type || !(value > 0)) return 0
  return Math.max(0, Math.min(total, type === 'percent' ? Math.round((total * value) / 100) : value))
}

/**
 * The staff change an order while it is new or being prepared (product owner, 2026-11-24): quantities, items
 * added or taken out, the note, and a discount (a percentage or a toman amount). The server checks the stock and
 * the state again; this only keeps within what the menu says can still be made.
 *
 * Without an `order`, the staff place a new one (2026-11-25), for someone at the counter or on the phone: the
 * menu is listed by category to tap items from, with the customer's name and a seat, both optional.
 */
export default function StaffOrderEditor({
  order,
  onClose,
  onSaved,
}: {
  order?: Order
  onClose: () => void
  onSaved: () => void
}) {
  const creating = !order
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [maxPerItem, setMaxPerItem] = useState(99)
  const [seatCount, setSeatCount] = useState(0)
  const [lines, setLines] = useState<Line[]>(() =>
    (order?.items ?? []).map((it) => ({ id: it.id, name: it.name, price: it.price, qty: it.qty })),
  )
  const [note, setNote] = useState(order?.note || '')
  const [customerName, setCustomerName] = useState('')
  const [seat, setSeat] = useState('')
  const [mode, setMode] = useState<DiscountMode>(() =>
    order?.discountCode ? 'keep' : order?.discountType ?? 'none',
  )
  const [value, setValue] = useState(() => (order?.discountCode ? '' : String(order?.discountValue ?? '')))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchAdminMenu()
      .then((answer) => {
        setMenu(answer.menu)
        if (answer.maxPerItem) setMaxPerItem(answer.maxPerItem)
        setSeatCount(answer.seatCount || 0)
      })
      .catch(() =>
        setError(creating ? 'منو خوانده نشد؛ دوباره امتحان کنید' : 'منو خوانده نشد؛ فقط تعداد آیتم‌های همین سفارش را می‌شود عوض کرد'),
      )
  }, [creating])

  // What this order already holds counts as its own: only more than that must still be makeable.
  const held = useMemo(() => Object.fromEntries((order?.items ?? []).map((it) => [it.id, it.qty])), [order?.items])
  function capOf(id: string) {
    const left = menu.find((m) => m.id === id)?.left
    return Math.min(maxPerItem, (left === null || left === undefined ? maxPerItem : left) + (held[id] || 0))
  }

  function setQty(id: string, qty: number) {
    setLines((prev) =>
      qty <= 0 ? prev.filter((l) => l.id !== id) : prev.map((l) => (l.id === id ? { ...l, qty: Math.min(qty, capOf(id)) } : l)),
    )
  }

  /** One more of an item: a new line, or one more on its line. From the lines as they are (taps can come faster than redraws). */
  function addItem(id: string) {
    const item = menu.find((m) => m.id === id)
    if (!item) return
    setLines((prev) => {
      const line = prev.find((l) => l.id === id)
      if (!line) return capOf(id) > 0 ? [...prev, { id: item.id, name: item.name, price: item.price, qty: 1 }] : prev
      return line.qty < capOf(id) ? prev.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : prev
    })
  }

  const addable = menu.filter((m) => !lines.some((l) => l.id === m.id) && capOf(m.id) > 0)
  const categories = [...new Set(addable.map((m) => m.category))]

  const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0)
  const typed = Number(value)
  const off =
    mode === 'keep'
      ? discountOf(order?.discountType, order?.discountValue ?? 0, subtotal)
      : mode === 'none'
        ? 0
        : discountOf(mode, typed, subtotal)
  const valueBad =
    (mode === 'percent' || mode === 'amount') &&
    (!Number.isInteger(typed) || typed < 1 || (mode === 'percent' && typed > 100))

  async function save() {
    setSaving(true)
    setError('')
    let discount: StaffDiscount | null | undefined
    if (mode === 'none') discount = order?.discountType ? null : undefined
    else if (mode === 'percent' || mode === 'amount') discount = { type: mode, value: typed }
    const items = lines.map((l) => ({ id: l.id, qty: l.qty }))
    try {
      if (order) {
        await updateOrderContents(order.id, { items, note, ...(discount !== undefined ? { discount } : {}) })
      } else {
        await createStaffOrder({
          items,
          note,
          customerName: customerName.trim(),
          seat: seat ? Number(seat) : null,
          ...(discount ? { discount } : {}),
        })
      }
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : creating ? 'ثبت سفارش ناموفق بود' : 'ذخیره سفارش ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  const who = creating && (
    <div className="staff-order-who">
      <input
        type="text"
        value={customerName}
        onChange={(e) => setCustomerName(e.target.value)}
        maxLength={40}
        placeholder="نام مشتری (اختیاری)"
        aria-label="نام مشتری"
      />
      <select value={seat} onChange={(e) => setSeat(e.target.value)} aria-label="صندلی">
        <option value="">بدون صندلی</option>
        {Array.from({ length: seatCount }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            صندلی {(i + 1).toLocaleString('fa-IR')}
          </option>
        ))}
      </select>
    </div>
  )

  const linesView = (
    <>
      {lines.map((l) => (
        <div key={l.id} className="sheet-line">
          <span>{l.name}</span>
          <div className="qty-control">
            <button type="button" onClick={() => setQty(l.id, l.qty - 1)} aria-label={`کم کردن ${l.name}`}>
              −
            </button>
            <span>{l.qty}</span>
            <button
              type="button"
              onClick={() => setQty(l.id, l.qty + 1)}
              disabled={l.qty >= capOf(l.id)}
              aria-label={`اضافه کردن ${l.name}`}
            >
              +
            </button>
          </div>
          <strong>{formatPrice(l.price * l.qty)}</strong>
        </div>
      ))}
      {lines.length === 0 && (
        <p className="empty">{creating ? 'از منو آیتم‌ها را انتخاب کنید.' : 'سفارش خالی است؛ آیتمی اضافه کنید یا سفارش را لغو کنید.'}</p>
      )}
    </>
  )

  // A new order: the whole menu by category, one tap adds an item (again, one more).
  const menuView = creating && (
    <div className="staff-menu" aria-label="منو">
      {[...new Set(menu.map((m) => m.category))].map((c) => (
        <section key={c}>
          <h3>{c}</h3>
          {menu
            .filter((m) => m.category === c)
            .map((m) => {
              const inOrder = lines.find((l) => l.id === m.id)?.qty ?? 0
              const out = capOf(m.id) <= inOrder
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`staff-menu-item${inOrder ? ' picked' : ''}`}
                  disabled={out}
                  onClick={() => addItem(m.id)}
                  aria-label={`${m.name}، ${formatPrice(m.price)}${inOrder ? `، ${inOrder.toLocaleString('fa-IR')} عدد در سفارش` : ''}`}
                >
                  <span>{m.name}</span>
                  <small>{out && !inOrder ? 'تمام شده' : formatPrice(m.price)}</small>
                  {inOrder > 0 && <b>{inOrder.toLocaleString('fa-IR')}</b>}
                </button>
              )
            })}
        </section>
      ))}
    </div>
  )

  const addSelect = !creating && addable.length > 0 && (
    <select value="" onChange={(e) => addItem(e.target.value)} aria-label="افزودن آیتم">
      <option value="">+ افزودن آیتم از منو</option>
      {categories.map((c) => (
        <optgroup key={c} label={c}>
          {addable
            .filter((m) => m.category === c)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {formatPrice(m.price)}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  )

  const details = (
    <>
      <textarea placeholder="یادداشت سفارش" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />

      <div className="staff-discount">
        <label>
          تخفیف
          <select value={mode} onChange={(e) => setMode(e.target.value as DiscountMode)}>
            {order?.discountCode && <option value="keep">کد {order.discountCode}</option>}
            <option value="none">بدون تخفیف</option>
            <option value="percent">درصد</option>
            <option value="amount">مبلغ (تومان)</option>
          </select>
        </label>
        {(mode === 'percent' || mode === 'amount') && (
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={mode === 'percent' ? 100 : undefined}
            step={mode === 'percent' ? 1 : 1000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={mode === 'percent' ? 'مثلاً ۱۰' : 'مثلاً ۲۰۰۰۰'}
            aria-label={mode === 'percent' ? 'درصد تخفیف' : 'مبلغ تخفیف به تومان'}
            dir="ltr"
          />
        )}
      </div>
    </>
  )

  // The total and the buttons: at the foot of the sheet (for a new order, held there while the rest scrolls; a
  // child of the sheet itself, since a held element cannot leave the box it is in).
  const footer = (
    <div className="staff-order-footer">
      <div className="sheet-total">
        <span>جمع</span>
        <span>{formatPrice(subtotal)}</span>
      </div>
      {off > 0 && (
        <>
          <div className="sheet-discount">
            <span>تخفیف</span>
            <span>−{formatPrice(off)}</span>
          </div>
          <div className="sheet-total">
            <span>قابل پرداخت</span>
            <span>{formatPrice(subtotal - off)}</span>
          </div>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
      <div className="staff-order-buttons">
        <button className="btn btn-primary" type="button" disabled={saving || lines.length === 0 || valueBad} onClick={save}>
          {saving ? (creating ? 'در حال ثبت…' : 'در حال ذخیره…') : creating ? 'ثبت سفارش' : 'ذخیره تغییرات'}
        </button>
        <button className="btn btn-ghost" type="button" disabled={saving} onClick={onClose}>
          انصراف
        </button>
      </div>
    </div>
  )

  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={() => !saving && onClose()} />
      <div
        className={`sheet staff-order-editor${creating ? ' creating' : ''}`}
        role="dialog"
        aria-modal
        aria-label={creating ? 'سفارش جدید' : 'ویرایش سفارش'}
      >
        <h2>{creating ? 'سفارش جدید' : `ویرایش سفارش${order.customerName ? ` · ${order.customerName}` : ''}`}</h2>
        {creating ? (
          <>
            {who}
            {/* On a phone one column, the menu first; on a wider screen the menu and the order side by side. */}
            <div className="staff-create">
              <section className="staff-create-menu">{menuView}</section>
              <section className="staff-create-order">
                {linesView}
                {details}
              </section>
            </div>
            {footer}
          </>
        ) : (
          <>
            {linesView}
            {addSelect}
            {details}
            {footer}
          </>
        )}
      </div>
    </>,
    document.body,
  )
}
