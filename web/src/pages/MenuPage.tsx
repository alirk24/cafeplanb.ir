import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  checkDiscountCode,
  clearUserToken,
  deleteGuestOrder,
  deleteMyOrder,
  fetchGuestOrders,
  fetchMe,
  fetchMenu,
  keptMenu,
  fetchMyOrders,
  reviewGuestOrder,
  reviewMyOrder,
  getUserToken,
  placeOrder,
  updateGuestOrder,
  updateMyOrder,
  menuPhotoUrl,
} from '../api'
import { ORDERS_CLAIMED_EVENT, readGuestOrderRefs, rememberGuestOrder } from '../guestOrders'
import CafeIcon, { type CafeIconName } from '../components/CafeIcon'
import { useFeatures } from '../useFeatures'
import clubLogo from '../components/planb-club.svg'
import winterWindow from '../components/winter-window.svg'
import './CafePages.css'
import OrderRating from '../components/OrderRating'
import CartSuggestions from '../components/CartSuggestions'
import OrderFeedbackPrompt from '../components/OrderFeedbackPrompt'
import { useOrderRefresh } from '../useOrderRefresh'
import { useSocialNotifications } from '../useSocialNotifications'
import EnamadSeal from '../components/EnamadSeal'
import OrderPrice from '../components/OrderPrice'
import type { AppliedDiscount, CartItem, MenuItem, Order, User } from '../types'
import { formatPrice, formatTime, getSeatFromUrl } from '../utils'

const categoryIcons: Record<string, CafeIconName> = {
  'همه': 'grid',
  'قهوه گرم': 'cup',
  'قهوه سرد': 'cold',
  'شیک و نوشیدنی': 'shake',
  'چای و دمنوش': 'tea',
  'کیک و دسر': 'cake',
}

/** What a customer reads on their own order. "New" means the staff have not accepted it yet. */
const MY_ORDER_STATUS: Record<string, string> = {
  new: 'در انتظار تأیید',
  preparing: 'تأیید شد · در حال آماده‌سازی',
  ready: 'آماده است',
  done: 'تحویل شد',
  cancelled: 'لغو شد',
}
/** A member's history can be long; the cart shows the latest of it (all of it is on their profile). */
const MY_ORDERS_SHOWN = 10

/** An order its own customer deleted is gone from their list here (the staff still see it, as cancelled). */
const notDeleted = (order: Order) => order.cancelledBy !== 'customer'

/** The name a guest gave last time on this device, offered again; storage may be missing or full. */
const GUEST_NAME_KEY = 'planb_guest_name'
function readGuestName() {
  try {
    return localStorage.getItem(GUEST_NAME_KEY) || ''
  } catch {
    return ''
  }
}
function keepGuestName(name: string) {
  try {
    localStorage.setItem(GUEST_NAME_KEY, name)
  } catch {
    // Not kept: the guest types it again next time.
  }
}

/** What a discount takes off a total: a percentage of it, or a fixed amount, never more than the total. */
function discountAmount(type: 'percent' | 'amount' | undefined, value: number | undefined, total: number) {
  if (!type || !value) return 0
  return Math.max(0, Math.min(total, type === 'percent' ? Math.round((total * value) / 100) : value))
}

export default function MenuPage() {
  const { christmasTheme } = useFeatures()
  const navigate = useNavigate()
  const location = useLocation()
  // Sent from the profile to change one of the member's orders (product owner, 2026-11-24): once their orders and
  // the menu are read, that order goes into the cart with the sheet open, and saving, deleting or closing it goes
  // back to the profile. Read once: a reload of this page does not open it again.
  const [editRequest] = useState(() => (location.state as { editOrderId?: string } | null)?.editOrderId ?? null)
  const [editHandled, setEditHandled] = useState(false)
  const [fromProfile, setFromProfile] = useState(false)
  // Whose orders were last read (a member's id, or null for this device's guest orders), so the request above
  // waits for the member's own list rather than the guest list read before they were known.
  const [ordersReadFor, setOrdersReadFor] = useState<string | null | undefined>(undefined)
  const seat = getSeatFromUrl()
  // The menu as last read (this visit or an earlier one), shown at once; a fresh copy is read behind it.
  const [kept] = useState(keptMenu)
  const [menu, setMenu] = useState<MenuItem[]>(() => kept?.menu ?? [])
  const [cat, setCat] = useState('همه')
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])
  const [accepted, setAccepted] = useState<{ id: string; token: string }>()
  const recommendationToken = accepted?.token
  const [sheetOpen, setSheetOpen] = useState(false)
  const [note, setNote] = useState('')
  // Someone ordering without an account gives their name; the staff see the order under it.
  const [guestName, setGuestName] = useState(readGuestName)
  const nameInput = useRef<HTMLInputElement>(null)
  const [nameChecked, setNameChecked] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // The line shown above the guest's orders after one was placed or changed.
  const [notice, setNotice] = useState('')
  // The customer's own orders (a member's from their account, a guest's from this device), and the one being
  // changed (its lines are in the cart).
  const [myOrders, setMyOrders] = useState<Order[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  // The discount code: what is typed, and the campaign it turned out to be once checked.
  const [codeInput, setCodeInput] = useState('')
  const [discount, setDiscount] = useState<AppliedDiscount | null>(null)
  const [codeError, setCodeError] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  // While an order is being changed: the customer took its discount code off (saving then removes it).
  const [orderCodeDropped, setOrderCodeDropped] = useState(false)
  // "Delete order" asks once more before it does anything.
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!kept)

  // The most of one item an order may hold (the server says: 99, no real limit since 2026-11-25).
  const [maxPerItem, setMaxPerItem] = useState(kept?.maxPerItem ?? 99)
  // While an order is being changed: what it already holds of each item, which counts as its own.
  const [heldByOrder, setHeldByOrder] = useState<Record<string, number>>({})

  /** Reads the menu again, with how many of each item can still be ordered. */
  const loadMenu = useCallback(async () => {
    const menuData = await fetchMenu()
    setMenu(menuData.menu)
    if (menuData.maxPerItem) setMaxPerItem(menuData.maxPerItem)
  }, [])

  useEffect(() => {
    loadMenu()
      // With a kept menu on screen, a failed refresh says nothing: what is shown is still the menu.
      .catch(() => !kept && setError('منو بارگذاری نشد'))
      .finally(() => setLoading(false))
  }, [loadMenu, kept])

  /**
   * How many of `item` this cart may hold: the per-order limit, and no more than the store can still make (plus
   * what the order being changed already holds). Zero means it is out (ناموجود).
   */
  function capOf(item: MenuItem) {
    const fresh = menu.find((m) => m.id === item.id) || item
    const left = fresh.left === null || fresh.left === undefined ? maxPerItem : fresh.left
    return Math.min(maxPerItem, left + (heldByOrder[item.id] || 0))
  }

  useEffect(() => {
    if (!getUserToken()) return
    fetchMe()
      .then((data) => setUser(data.user))
      .catch(() => {
        clearUserToken()
        setUser(null)
      })
  }, [])

  // The club button pulses for unread messages and waiting game turns.
  const notifications = useSocialNotifications(Boolean(user))
  const waiting = notifications.unread + notifications.dozTurns
  const clubLabel = user ? 'پیام‌های پلن بی کلاب' : 'ورود به پلن بی کلاب'

  const categories = useMemo(() => {
    const set = new Set(menu.map((m) => m.category))
    return ['همه', ...Array.from(set)]
  }, [menu])

  // "همه" shows each category's items together, in the categories' order: an item the staff adds later is read
  // back at the end of the menu, and still belongs with its own category.
  const grouped = useMemo(
    () => categories.slice(1).flatMap((c) => menu.filter((m) => m.category === c)),
    [categories, menu],
  )
  const search = query.trim().toLocaleLowerCase()
  const filtered = grouped.filter(item =>
    (cat === 'همه' || item.category === cat) &&
    (!search || [item.name, item.desc, item.category].some(value => value?.toLocaleLowerCase().includes(search)))
  )

  const cartTotal = cart.reduce((s, i) => s + i.price * i.qty, 0)
  const cartCount = cart.reduce((s, i) => s + i.qty, 0)

  function setQty(item: MenuItem, wanted: number) {
    const qty = Math.min(wanted, capOf(item))
    if (qty <= 0 && accepted?.id === item.id) setAccepted(undefined)
    if (wanted > 0 && qty <= 0) return
    // Taking the last thing out of the cart closes the cart: there is nothing left in it to look at. An order
    // being changed is different, since emptying it is one step on the way to deleting or refilling it.
    const emptiesCart = qty <= 0 && cart.length === 1 && cart[0].id === item.id
    if (emptiesCart && sheetOpen && !editingId) setSheetOpen(false)
    setCart((prev) => {
      const existing = prev.find((p) => p.id === item.id)
      if (qty <= 0) return prev.filter((p) => p.id !== item.id)
      if (existing) {
        return prev.map((p) => (p.id === item.id ? { ...p, qty } : p))
      }
      return [...prev, { ...item, qty }]
    })
  }

  function qtyOf(id: string) {
    return cart.find((c) => c.id === id)?.qty || 0
  }

  const userId = user?.id
  const loadMyOrders = useCallback(async () => {
    try {
      if (userId) {
        setMyOrders((await fetchMyOrders({ fresh: true })).orders.filter(notDeleted).slice(0, MY_ORDERS_SHOWN))
        setOrdersReadFor(userId)
        return
      }
      const refs = readGuestOrderRefs()
      setMyOrders(refs.length ? (await fetchGuestOrders(refs.map((r) => r.token))).orders.filter(notDeleted) : [])
      setOrdersReadFor(null)
    } catch {
      // The list keeps what it had; the next read tries again.
    }
  }, [userId])

  /** A served order's stars and comment, sent as the member's or with this device's secret for a guest's order. */
  async function rate(order: Order, payload: { rating: number; review: string }) {
    const ref = readGuestOrderRefs().find((r) => r.id === order.id)
    let saved: Order
    if (userId) saved = (await reviewMyOrder(order.id, payload)).order
    else if (ref) saved = (await reviewGuestOrder(ref, payload)).order
    else throw new Error('این سفارش روی این دستگاه ثبت نشده')
    setMyOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, rating: saved.rating, review: saved.review, reviewedAt: saved.reviewedAt } : o)))
    return saved
  }

  // The customer sees their orders move through the kitchen without reloading: the list is re-read every few
  // seconds while any order is still on its way, and at once when guest orders have just moved to the account.
  const ordersActive = myOrders.some((o) => o.status !== 'done' && o.status !== 'cancelled')
  useEffect(() => {
    loadMyOrders()
    window.addEventListener(ORDERS_CLAIMED_EVENT, loadMyOrders)
    return () => window.removeEventListener(ORDERS_CLAIMED_EVENT, loadMyOrders)
  }, [loadMyOrders])
  useOrderRefresh(loadMyOrders, ordersActive)

  const barOpen = cartCount > 0 || myOrders.length > 0
  const editingOrder = myOrders.find((o) => o.id === editingId) || null
  // While an order is being changed, its own discount stays unless the customer takes its code off (product owner,
  // 2026-11-24: a code can be entered again in a change). A discount the staff gave stays, and no code is offered.
  const staffDiscount = editingOrder?.discountBy === 'staff'
  const keepsOrderDiscount = Boolean(editingOrder?.discountType) && !discount && !orderCodeDropped
  // What comes off the cart: a code just checked, else the discount the order being changed already has.
  const cartDiscount = discount
    ? discountAmount(discount.type, discount.value, cartTotal)
    : keepsOrderDiscount
      ? discountAmount(editingOrder?.discountType, editingOrder?.discountValue, cartTotal)
      : 0
  // The code field shows when nothing is off yet; never over a discount the staff gave.
  const offersCode = !discount && !keepsOrderDiscount && !staffDiscount
  const payable = cartTotal - cartDiscount
  // A new order without an account needs a name (the server asks the same); a member's, or a change, does not.
  const asksName = !user && !getUserToken() && !editingId
  const nameMissing = asksName && guestName.trim().length < 2
  const showNameError = nameChecked && nameMissing

  async function applyCode() {
    setCodeBusy(true)
    setCodeError('')
    try {
      const items = cart.map((c) => ({ id: c.id, qty: c.qty }))
      const result = await checkDiscountCode(codeInput, items, editingId ?? undefined)
      setDiscount(result.discount)
      setCodeInput('')
    } catch (e) {
      setDiscount(null)
      setCodeError(e instanceof Error ? e.message : 'کد تخفیف بررسی نشد')
    } finally {
      setCodeBusy(false)
    }
  }

  function clearCode() {
    setDiscount(null)
    setCodeInput('')
    setCodeError('')
  }

  /** Puts one of the customer's orders back in the cart to be changed; saving replaces the order with the cart. */
  function startEdit(order: Order) {
    setCart(
      order.items.flatMap((line) => {
        const item = menu.find((m) => m.id === line.id)
        return item ? [{ ...item, qty: line.qty }] : [] // an item no longer on the menu cannot be re-ordered
      }),
    )
    setNote(order.note || '')
    setHeldByOrder(Object.fromEntries(order.items.map((line) => [line.id, line.qty])))
    setEditingId(order.id)
    setNotice('')
    setError('')
    clearCode()
    setOrderCodeDropped(false)
  }

  /** Leaves the order as it is and empties the cart of its lines. */
  function cancelEdit() {
    setEditingId(null)
    setHeldByOrder({})
    setConfirmingDelete(false)
    setCart([])
    setNote('')
    setError('')
    clearCode()
    setOrderCodeDropped(false)
  }

  /** Closing the sheet in the middle of changing an order drops the unsaved changes with it. */
  function closeSheet() {
    setNameChecked(false)
    if (editingId) cancelEdit()
    setSheetOpen(false)
    backToProfile()
  }

  /**
   * A change begun from the profile ends there, whichever way it ended. The menu's place in the history is
   * replaced, so "back" from the profile does not land on a menu that opens the same change again.
   */
  function backToProfile() {
    if (!fromProfile) return
    setFromProfile(false)
    navigate('/profile#orders', { replace: true })
  }

  // The order the profile asked to change, once the member's own orders and the menu are both read. Set while
  // rendering (React's way to follow data that arrives), once: `editHandled` stops it from running again.
  if (editRequest && !editHandled && user && ordersReadFor === user.id && menu.length > 0) {
    setEditHandled(true)
    const order = myOrders.find((o) => o.id === editRequest)
    if (order?.editable) {
      startEdit(order)
      setFromProfile(true)
      setSheetOpen(true)
    } else {
      setError('این سفارش تأیید شده و دیگر قابل ویرایش نیست')
    }
  }

  /** The customer takes back an order the staff have not accepted yet. */
  async function deleteOrder() {
    if (!editingId) return
    setSubmitting(true)
    setError('')
    try {
      if (user) {
        await deleteMyOrder(editingId)
      } else {
        const ref = readGuestOrderRefs().find((r) => r.id === editingId)
        if (!ref) throw new Error('این سفارش روی این دستگاه پیدا نشد')
        await deleteGuestOrder(ref)
      }
      cancelEdit()
      setNotice('سفارش حذف شد')
      setSheetOpen(false)
      backToProfile()
    } catch (e) {
      setConfirmingDelete(false)
      setError(e instanceof Error ? e.message : 'حذف سفارش ناموفق بود')
    } finally {
      setSubmitting(false)
      loadMyOrders()
    }
  }

  async function submit() {
    if (nameMissing) {
      setNameChecked(true)
      nameInput.current?.focus({ preventScroll: true })
      nameInput.current?.scrollIntoView({ block: 'center' })
      return
    }
    setNameChecked(false)
    setSubmitting(true)
    setError('')
    const items = cart.map((c) => ({ id: c.id, qty: c.qty }))
    try {
      if (editingId) {
        // A new code replaces the order's; a code taken off is removed (''); otherwise the order keeps its own.
        const discountCode = discount ? discount.code : orderCodeDropped ? '' : undefined
        const change = { items, note, ...(discountCode !== undefined ? { discountCode } : {}) }
        if (user) {
          await updateMyOrder(editingId, change)
        } else {
          const ref = readGuestOrderRefs().find((r) => r.id === editingId)
          if (!ref) throw new Error('این سفارش روی این دستگاه پیدا نشد')
          await updateGuestOrder(ref, change)
        }
        setNotice('تغییرات سفارش ذخیره شد')
        setEditingId(null)
        setHeldByOrder({})
        loadMenu().catch(() => {})
        setCart([])
        setNote('')
        clearCode()
        setOrderCodeDropped(false)
        await loadMyOrders()
        if (fromProfile) {
          setSheetOpen(false)
          backToProfile()
        }
        return
      }
      // A seat-less order from someone without an account must register first:
      // keep the cart and send them to sign up, then the order is placed.
      if (!seat && !user && !getUserToken()) {
        sessionStorage.setItem(
          'planb.pendingOrder',
          JSON.stringify({
            items: cart.map((c) => ({ id: c.id, qty: c.qty })),
            recommendationToken,
            seat,
            note,
            discountCode: discount?.code ?? null,
            guestName: guestName.trim(),
          }),
        )
        navigate('/register')
        return
      }
      const name = asksName ? guestName.trim() : undefined
      const result = await placeOrder({ seat, items, note, discountCode: discount?.code, guestName: name, recommendationToken })
      setAccepted(undefined)
      if (name) keepGuestName(name)
      // What this order holds is no longer free for the next one.
      loadMenu().catch(() => {})
      setCart([])
      setNote('')
      clearCode()
      // A signed-in member's order is on their profile, and that is where they are taken (it is also listed
      // here in the cart when they come back). A guest's order stays here, with its status.
      if (user) {
        setSheetOpen(false)
        navigate('/profile#orders')
        return
      }
      if (result.guestToken) rememberGuestOrder({ id: result.order.id, token: result.guestToken })
      setNotice('سفارش ثبت شد')
      await loadMyOrders()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت سفارش ناموفق بود')
      // Something may have run out meanwhile: the menu shows it at once.
      loadMenu().catch(() => {})
      // Accepted by the staff while it was being changed: show its real state again.
      if (editingId) loadMyOrders()
    } finally {
      setSubmitting(false)
    }
  }

  const feedbackPrompt = ordersReadFor === (userId ?? null) && cart.length === 0 && !editingId && (
    <OrderFeedbackPrompt orders={myOrders} send={rate} />
  )

  return (
    <div className={`menu-page${barOpen ? ' cart-open' : ''}${kept ? ' from-kept' : ''}`}>

      <div className="cafe-view">
        <header className="cafe-top">
          <div className="wrap between">
            <div className="flex">
              <Link to="/skills" aria-label="باشگاه پلن بی">
                <picture>
                  <source srcSet="/plan-b-dark.png" media="(prefers-color-scheme: dark)" />
                  <img className="logo" src="/plan-b-light.png" alt="پلن بی" />
                </picture>
              </Link>
              {seat && <span className="seat flex"><CafeIcon name="chair" />صندلی {seat.toLocaleString('fa-IR')}</span>}
            </div>
            <button className="action dark" type="button" onClick={() => setSheetOpen(true)}>
              <CafeIcon name="bag" />
              {cartCount || !myOrders.length ? 'سبد خرید' : 'سفارش‌های من'}
              <span className="count">{(cartCount || myOrders.length).toLocaleString('fa-IR')}</span>
            </button>
          </div>
        </header>
        <main className="wrap">
          <section className="cafe-hero">
            <img className="hero-art" src="/cafe-window.svg" alt="" />
            {christmasTheme && <img className="hero-art" src={winterWindow} alt="" />}
            <div className="heroCopy">
              <div className="eyebrow">کافه پلن بی</div>
              <h1>امروز چی میل داری؟</h1>
              <label className="field">
                <CafeIcon name="search" />
                <input type="search" aria-label="جست‌وجو در منو" placeholder="جست‌وجو در منو…"
                  value={query} onChange={event => setQuery(event.target.value)} />
              </label>
            </div>
          </section>
          {error && !sheetOpen && <p className="error-text">{error}</p>}
          {!sheetOpen && feedbackPrompt}
          <nav className="categories" aria-label="دسته‌بندی منو">
            {categories.map(c => (
              <button key={c} type="button" className={cat === c ? 'chip on' : 'chip'} aria-pressed={cat === c}
                onClick={(event) => {
                  setCat(c)
                  const nav = event.currentTarget.parentElement
                  if (nav && nav.getBoundingClientRect().top <= 1) nav.scrollIntoView()
                }}>
                <CafeIcon name={categoryIcons[c] || 'cup'} />{c}
              </button>
            ))}
          </nav>
          <div className="between menuTitle">
            <h2>{search ? 'نتیجهٔ جست‌وجو' : cat === 'همه' ? 'منوی کافه' : cat}</h2>
            {!loading && <small aria-live="polite">{filtered.length.toLocaleString('fa-IR')} آیتم</small>}
          </div>
          {loading ? <p className="empty">در حال بارگذاری منو…</p> :
            filtered.length === 0 ? <p className="empty">آیتمی پیدا نشد.</p> :
            <div className="product-grid">
              {filtered.map(item => {
                const q = qtyOf(item.id)
                const cap = capOf(item)
                const out = cap <= 0 && q === 0
                const photo = item.photo ? menuPhotoUrl(item.photo) : null
                return (
                  <article key={item.id} className={out ? 'item unavailable' : 'item'}>
                    <div className="product" key={photo}>
                      <CafeIcon name={categoryIcons[item.category] || 'cup'} />
                      {photo && <img src={photo} alt="" loading="lazy" decoding="async"
                        onLoad={({ currentTarget }) => {
                          currentTarget.parentElement!.style.backgroundImage = 'url("' + currentTarget.src + '")'
                        }}
                        onError={({ currentTarget }) => { currentTarget.hidden = true }}
                      />}
                    </div>
                    <h3>{item.name}</h3>
                    {item.desc && <p>{item.desc}</p>}
                    <div className="between">
                      <span className="price">{item.price.toLocaleString('fa-IR')} <small>تومان</small></span>
                      {out ? <span className="menu-sold-out">ناموجود</span> : (
                        <div className={q ? 'qty' : 'qty add'}>
                          <button type="button" disabled={q >= cap} onClick={() => setQty(item, q + 1)}
                            aria-label={q >= cap ? 'حداکثر تعداد ' + item.name : 'افزودن ' + item.name}>
                            <CafeIcon name="plus" />
                          </button>
                          {q > 0 && <>
                            <b>{q.toLocaleString('fa-IR')}</b>
                            <button type="button" onClick={() => setQty(item, q - 1)} aria-label={'کم کردن ' + item.name}>
                              <CafeIcon name="minus" />
                            </button>
                          </>}
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          }
          <EnamadSeal />
        </main>
      </div>

      {!sheetOpen &&
        createPortal(
          <Link
            to="/social"
            // The bottom bar on the next page opens out of this button.
            state={{ fromMenuButton: true }}
            className={`menu-social-fab${barOpen ? ' above-cart' : ''}${waiting > 0 ? ' has-news' : ''}`}
            title={clubLabel}
            aria-label={waiting > 0 ? `${clubLabel}، ${waiting.toLocaleString('fa-IR')} اعلان جدید` : clubLabel}
          >
            <img src={clubLogo} alt="" />
          </Link>,
          document.body,
        )}

      {barOpen && !sheetOpen && (
        <button className="menu-checkout" type="button" onClick={() => setSheetOpen(true)}>
          <CafeIcon name="bag" />
          {cartCount > 0 ? <>سبد خرید ({cartCount.toLocaleString('fa-IR')}) <strong>{formatPrice(payable)}</strong></>
            : <>سفارش‌های من ({myOrders.length.toLocaleString('fa-IR')})</>}
        </button>
      )}

      {sheetOpen && (
        <>
          <div className="sheet-backdrop" onClick={() => !submitting && closeSheet()} />
          <div className="sheet" role="dialog" aria-label="سبد و سفارش‌ها" aria-modal>
            <button className="cart-close" aria-label="بستن" type="button" disabled={submitting} onClick={closeSheet}>
              <CafeIcon name="close" />
            </button>
            {(cart.length > 0 || editingId) && (
              <>
                <h2>{editingId ? 'ویرایش سفارش' : 'سبد سفارش'}</h2>
                {cart.map((c) => (
                  <div key={c.id} className="sheet-line">
                    <span>{c.name}</span>
                    <div className="qty-control">
                      <button type="button" onClick={() => setQty(c, c.qty - 1)} aria-label={`کم کردن ${c.name}`}>
                        −
                      </button>
                      <span>{c.qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty(c, c.qty + 1)}
                        disabled={c.qty >= capOf(c)}
                        aria-label={`اضافه کردن ${c.name}`}
                      >
                        +
                      </button>
                    </div>
                    <strong>{formatPrice(c.price * c.qty)}</strong>
                  </div>
                ))}
                {!editingId && !recommendationToken && cart.length > 0 && (
                  <CartSuggestions key={JSON.stringify([discount?.code, cart.map(item => [item.id, item.qty])])}
                    discountCode={discount?.code}
                    cart={cart} menu={menu} disabled={submitting}
                    onAdd={(item, token) => {
                      setQty(item, 1)
                      setAccepted({ id: item.id, token })
                    }} />
                )}
                {editingId && cart.length === 0 && (
                  <p className="empty">چیزی در سفارش نمانده؛ از منو اضافه کن یا انصراف بده.</p>
                )}
                {asksName && (
                  <>
                    <input
                      ref={nameInput}
                      className="skill-input order-name"
                      placeholder="اسمت (برای ثبت سفارش)"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      maxLength={40}
                      autoComplete="name"
                      aria-label="اسم"
                      aria-invalid={showNameError}
                      aria-describedby={showNameError ? 'guest-name-error' : undefined}
                      required
                    />
                    {showNameError && (
                      <p id="guest-name-error" className="error-text" role="alert">
                        {guestName.trim() ? 'اسمت باید حداقل دو حرف داشته باشه.' : 'لطفاً برای ثبت سفارش اسمت رو بنویس.'}
                      </p>
                    )}
                  </>
                )}
                <textarea
                  placeholder="یادداشت سفارش (اختیاری)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />

                <div className="sheet-total">
                  <span>جمع</span>
                  <span>{formatPrice(cartTotal)}</span>
                </div>

                {/* A discount code, for members and guests alike, and in a change too, once the order's own code
                    is taken off (never over a discount the staff gave). */}
                {offersCode && (
                  <div className="discount-code">
                    <input
                      className="skill-input"
                      placeholder="کد تخفیف (اختیاری)"
                      value={codeInput}
                      onChange={(e) => {
                        setCodeInput(e.target.value)
                        setCodeError('')
                      }}
                      maxLength={20}
                      dir="ltr"
                      aria-label="کد تخفیف"
                    />
                    <button
                      className="btn btn-navy"
                      type="button"
                      disabled={codeBusy || codeInput.trim().length < 3 || cart.length === 0}
                      onClick={applyCode}
                    >
                      {codeBusy ? '…' : 'اعمال'}
                    </button>
                  </div>
                )}
                {codeError && <p className="error-text">{codeError}</p>}
                {cartDiscount > 0 && (
                  <>
                    <div className="sheet-discount">
                      <span>
                        {/* A code just checked, or the order's own discount; one the staff gave has no code: it is
                            the café's, and only the staff take it off. */}
                        تخفیف · {discount ? discount.title : editingOrder?.campaignTitle || 'کافه'}{' '}
                        {(discount ? discount.code : editingOrder?.discountCode) && (
                          <code dir="ltr">{discount ? discount.code : editingOrder?.discountCode}</code>
                        )}
                        {(discount || !staffDiscount) && (
                          <button
                            type="button"
                            className="discount-remove"
                            onClick={() => (discount ? clearCode() : setOrderCodeDropped(true))}
                          >
                            حذف
                          </button>
                        )}
                      </span>
                      <span>−{formatPrice(cartDiscount)}</span>
                    </div>
                    <div className="sheet-total">
                      <span>قابل پرداخت</span>
                      <span>{formatPrice(payable)}</span>
                    </div>
                  </>
                )}
                {error && <p className="error-text">{error}</p>}
                <button
                  className="btn btn-primary"
                  type="button"
                  // Clear of the discount code row (or the totals) above it.
                  style={{ width: '100%', marginTop: '1rem' }}
                  disabled={submitting || cart.length === 0}
                  onClick={submit}
                >
                  {submitting ? 'در حال ثبت…' : editingId ? 'ذخیره تغییرات' : 'ثبت سفارش'}
                </button>
                {/* The order itself can be taken back while it is still waiting; it asks once more first. */}
                {editingId && !confirmingDelete && (
                  <button
                    className="btn btn-danger-ghost"
                    type="button"
                    style={{ width: '100%', marginTop: '0.6rem' }}
                    disabled={submitting}
                    onClick={() => setConfirmingDelete(true)}
                  >
                    حذف سفارش
                  </button>
                )}
                {editingId && confirmingDelete && (
                  <div className="order-delete-confirm" role="alertdialog" aria-label="حذف سفارش">
                    <span>این سفارش حذف شود؟</span>
                    <button className="btn btn-danger btn-sm" type="button" disabled={submitting} onClick={deleteOrder}>
                      بله، حذف کن
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirmingDelete(false)}
                    >
                      نه
                    </button>
                  </div>
                )}
              </>
            )}

            {feedbackPrompt}
            {myOrders.length > 0 && (
              <section className="guest-orders" aria-label="سفارش‌های من">
                <h2>سفارش‌های من</h2>
                {notice && (
                  <p className="guest-orders-notice" role="status">
                    {notice}
                  </p>
                )}
                {myOrders.map((o) => (
                  <article key={o.id} className={`guest-order${o.id === editingId ? ' editing' : ''}`}>
                    <header>
                      <span className={`badge ${o.status}`}>{MY_ORDER_STATUS[o.status] || o.status}</span>
                      <span className="guest-order-time">
                        {o.seat ? `صندلی ${o.seat.toLocaleString('fa-IR')} · ` : ''}
                        {formatTime(o.createdAt)}
                      </span>
                    </header>
                    <ul>
                      {o.items.map((it) => (
                        <li key={it.id}>
                          {it.name} × {it.qty.toLocaleString('fa-IR')}
                        </li>
                      ))}
                    </ul>
                    {o.note && <p className="guest-order-note">یادداشت: {o.note}</p>}
                    {o.discountAmount ? (
                      <p className="guest-order-note">
                        تخفیف{o.discountCode ? ` (${o.discountCode})` : o.discountBy === 'staff' ? ' کافه' : ''}: −
                        {formatPrice(o.discountAmount)}
                      </p>
                    ) : null}
                    <footer>
                      <strong>
                        <OrderPrice order={o} />
                      </strong>
                      {/* Until the staff accept it, the order can still be changed. */}
                      {o.editable && o.id !== editingId && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={submitting}
                          onClick={() => startEdit(o)}
                        >
                          ویرایش
                        </button>
                      )}
                    </footer>
                    {/* Served: how was it? The café sees the stars and the comment in its feedback list. */}
                    {o.status === 'done' && <OrderRating order={o} send={(payload) => rate(o, payload)} />}
                  </article>
                ))}
              </section>
            )}

            {cart.length === 0 && !editingId && myOrders.length === 0 && <p className="empty">سبد خالی است.</p>}
          </div>
        </>
      )}
    </div>
  )
}
