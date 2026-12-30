export const DEPARTMENTS = ['bar', 'kitchen']

// Records from before the kitchen opened belong to the coffee shop and bar.
export const departmentOf = (record) => record.department ?? 'bar'

export function staffDepartment(staff) {
  if (staff?.role === 'owner') return null
  if (staff?.access?.department === 'all') return null
  if (DEPARTMENTS.includes(staff?.access?.department)) return staff.access.department
  if (['manager', 'barista', 'storekeeper', 'accountant'].includes(staff?.role)) return 'bar'
  if (staff?.role === 'cook' || staff?.role === 'food_manager') return 'kitchen'
  return null
}

export function inDepartment(record, department) {
  return !department || departmentOf(record) === department
}

export function orderDepartments(order) {
  return [...new Set((order.items || []).map(departmentOf))]
}

export function departmentOrder(order, department) {
  if (!department) return order
  const departments = orderDepartments(order)
  if (!departments.length) return department === 'bar' ? order : null
  if (!departments.includes(department)) return null
  if (departments.length === 1) return order

  const { tickets, departmentNotes, stockTaken, cost, costIncomplete, adminNote, ...fields } = order
  const items = order.items.filter((item) => inDepartment(item, department))
  const subtotal = items.reduce((sum, item) => sum + (item.lineTotal ?? item.price * item.qty), 0)
  const barSubtotal = order.items.filter((item) => inDepartment(item, 'bar'))
    .reduce((sum, item) => sum + (item.lineTotal ?? item.price * item.qty), 0)
  const fullSubtotal = order.subtotal ?? order.items.reduce((sum, item) => sum + (item.lineTotal ?? item.price * item.qty), 0)
  // Round one side only so the two reports always add up to the exact customer bill.
  const barTotal = fullSubtotal > 0 ? Math.round(order.total * (barSubtotal / fullSubtotal)) : order.total
  const total = department === 'bar' ? barTotal : order.total - barTotal
  return {
    ...fields,
    ...tickets?.[department],
    ...(order.status === 'cancelled' ? { status: 'cancelled' } : {}),
    items,
    subtotal,
    discountAmount: subtotal - total,
    total,
    adminNote: departmentNotes?.[department] ?? '',
    department,
    splitTicket: true,
  }
}

export function departmentOrders(orders, department) {
  return department ? orders.map((order) => departmentOrder(order, department)).filter(Boolean) : orders
}

export function combinedStatus(tickets) {
  if (tickets.every((ticket) => ticket.status === 'done')) return 'done'
  if (tickets.every((ticket) => ticket.status === 'cancelled')) return 'cancelled'
  if (tickets.every((ticket) => ['ready', 'done'].includes(ticket.status))) return 'ready'
  if (tickets.every((ticket) => ticket.status === 'new')) return 'new'
  return 'preparing'
}
