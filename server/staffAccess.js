import { iranDayKey } from './orderViews.js'
import { departmentOrder, staffDepartment } from './departments.js'

export const configurable = [
  'orders.view', 'orders.edit', 'orders.payment', 'orders.cancelReady', 'menu.view', 'menu.edit',
  'inventory.view', 'inventory.receive', 'inventory.manage', 'accounting.view', 'revenue.view',
  'profit.view', 'history.view', 'expenses.view', 'expenses', 'salaries.view',
]
export const requires = {
  'orders.edit': 'orders.view', 'orders.payment': 'orders.view', 'orders.cancelReady': 'orders.edit',
  'menu.edit': 'menu.view', 'inventory.receive': 'inventory.view', 'inventory.manage': 'inventory.view',
  'revenue.view': 'accounting.view', 'profit.view': 'accounting.view', 'history.view': 'accounting.view',
  'salaries.view': 'accounting.view', expenses: 'expenses.view',
}

export function validAccess(access) {
  if (!access || !['bar', 'kitchen', 'all'].includes(access.department) ||
      ![1, 7, 30, 0].includes(access.days) || !Array.isArray(access.permissions)) return false
  const allowed = access.permissions
  return allowed.length > 0 && allowed.length <= configurable.length && allowed.every(p =>
    configurable.includes(p) && (!requires[p] || allowed.includes(requires[p])))
}

// The request clock is authoritative. Overnight work is visible only while still open.
export function accessWindow(staff, now = new Date()) {
  const days = ['owner', 'community'].includes(staff.role) ? 0 : staff.access?.days ?? 1
  const today = iranDayKey(now)
  const key = n => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10)
  const first = days ? key(days - 1) : null
  const yesterday = key(1)
  const includes = at => {
    if (!first) return true
    const date = iranDayKey(at)
    return date >= first && date <= today
  }
  const order = o => includes(o.createdAt) || (iranDayKey(o.createdAt) === yesterday &&
    ['new', 'preparing', 'ready'].includes(o.status))
  return { days, today, first, includes, order, now }
}

export function writableOrder(req, order) {
  const view = order && departmentOrder(order, req.department)
  return view && req.window.order(view) ? view : null
}

export function accessSettings(staff, rolePermissions) {
  if (staff.role === 'owner' || staff.role === 'community') return null
  const permissions = rolePermissions.filter(p => configurable.includes(p))
  if (permissions.includes('accounting.view')) permissions.push('revenue.view', 'profit.view', 'history.view')
  return staff.access ?? { department: staffDepartment(staff) ?? 'bar', days: 1, permissions }
}
