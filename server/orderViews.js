/** Only the guest's device should have the secret that lets it edit an order. */
export function staffOrder(order) {
  const { guestToken, ...rest } = order
  void guestToken
  return rest
}

/** Keep internal staff notes out of member and guest order history. */
export function publicOrder(order) {
  const { adminNote, ...rest } = staffOrder(order)
  void adminNote
  return rest
}

function orderSearchText(value) {
  return String(value ?? '').toLowerCase()
    .replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
    .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
}

/** Count matching orders across all tabs before the status filter and pagination. */
export function filterOrders(db, orders, query, status) {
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
