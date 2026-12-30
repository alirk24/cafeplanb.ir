/** Only the guest's device should have the secret that lets it edit an order. */
export function staffOrder(order) {
  const { guestToken, pairing, ...rest } = order
  void pairing
  void guestToken
  return rest
}

/** Keep internal staff notes out of member and guest order history. */
export function publicOrder(order) {
  const { adminNote, tickets, departmentNotes, ...rest } = staffOrder(order)
  void adminNote
  void tickets
  void departmentNotes
  return rest
}

export const PAYMENT_TYPES = ['pos', 'cash', 'card', 'unpaid']

export function recordedPaymentType(order) {
  return PAYMENT_TYPES.includes(order.paymentType) ? order.paymentType : 'unrecorded'
}

/** Fill legacy blanks once, preserving the distinction between a default and a staff entry. */
export function backfillMissingPaymentTypes(orders) {
  let count = 0
  for (const order of orders) {
    const type = order.paymentType
    if (type != null && (typeof type !== 'string' || type.trim() !== '')) continue
    order.paymentType = 'pos'
    order.paymentTypeDefaulted = true
    count += 1
  }
  return count
}

const iranDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' })
const recentDays = { today: 1, yesterday: 2, 'last-7': 7, 'last-30': 30 }

export function iranDayKey(iso) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : iranDateFormatter.format(date)
}

function orderSearchText(value) {
  return String(value ?? '').toLowerCase()
    .replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
    .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
}

/** Apply date, payment and search before counting statuses or selecting a page. */
export function filterOrders(db, orders, { day, paymentType, search: query, status } = {}, now = new Date()) {
  if (Object.hasOwn(recentDays, day)) {
    const today = iranDayKey(now)
    const firstDay = new Date(today + 'T00:00:00Z')
    firstDay.setUTCDate(firstDay.getUTCDate() - recentDays[day] + 1)
    const start = firstDay.toISOString().slice(0, 10)
    const end = day === 'yesterday' ? start : today
    orders = orders.filter((order) => {
      const key = iranDayKey(order.createdAt)
      return key >= start && key <= end
    })
  } else if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    orders = orders.filter((order) => iranDayKey(order.createdAt) === day)
  }

  if (paymentType === 'unrecorded' || PAYMENT_TYPES.includes(paymentType)) {
    orders = orders.filter((order) => recordedPaymentType(order) === paymentType)
  }

  const search = typeof query === 'string' ? orderSearchText(query.trim()) : ''
  if (search) {
    const members = new Map((db.users || []).map((user) => [user.id, user.name]))
    const profiles = new Map((db.profiles || []).map((profile) => [profile.id, profile.name]))
    orders = orders.filter((order) => {
      const name = members.get(order.userId) || profiles.get(order.profileId) || order.guestName
      return (
        orderSearchText(order.seat) === search ||
        (search.length >= 4 && orderSearchText(order.id).startsWith(search)) ||
        orderSearchText(name).includes(search)
      )
    })
  }
  const counts = { all: orders.length, new: 0, preparing: 0, ready: 0, done: 0, cancelled: 0 }
  for (const order of orders) {
    if (Object.hasOwn(counts, order.status)) counts[order.status]++
  }
  if (status && status !== 'all') orders = orders.filter((o) => o.status === status)
  return { orders, counts }
}
