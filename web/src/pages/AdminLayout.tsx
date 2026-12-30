import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ADMIN_AUTH_EVENT, adminLogout, adminMe, clearAdminToken, getAdminToken, setAdminDepartment, type AdminSession } from '../api'
import { useEffect, useState } from 'react'
import AdminLogin from './AdminLogin'
import AdminAppBar from '../components/AdminAppBar'
import { AdminAccessContext } from '../components/AdminAccess'
import { useNewOrderEvents } from '../realtime'
import { playSound, useAudioUnlock } from '../sound'
import type { Department } from '../types'

const tehranDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' })
const departmentLabels = { bar: 'کافی‌شاپ و بار', kitchen: 'آشپزخانه و غذا' }

/**
 * The staff panel's sections, in the order the picker lists them, each with the permission it needs (staff.js on
 * the server holds the same rules and refuses the rest); the last leaves for the customer menu.
 */
export const SECTIONS: { path: string; label: string; permission: string | null }[] = [
  { path: '/admin', label: 'سفارش‌ها', permission: 'orders.view' },
  { path: '/admin/inventory', label: 'انبار', permission: 'inventory.view' },
  { path: '/admin/menu', label: 'منو', permission: 'menu.view' },
  { path: '/admin/recommendations', label: 'پیشنهادها', permission: 'staff' },
  { path: '/admin/accounting', label: 'حسابداری', permission: 'accounting.view' },
  { path: '/admin/expenses', label: 'هزینه‌ها و سود', permission: 'expenses.view' },
  { path: '/admin/xp', label: 'امتیازها', permission: 'xp' },
  { path: '/admin/missions', label: 'ماموریت‌ها', permission: 'missions' },
  { path: '/admin/skills', label: 'مهارت‌ها', permission: 'community' },
  { path: '/admin/projects', label: 'پروژه‌ها', permission: 'community' },
  { path: '/admin/invites', label: 'دعوت‌ها', permission: 'community' },
  { path: '/admin/reports', label: 'گزارش‌ها', permission: 'reports' },
  { path: '/admin/campaigns', label: 'تبلیغات', permission: 'campaigns' },
  { path: '/admin/emails', label: 'ایمیل‌ها', permission: 'emails' },
  { path: '/admin/access', label: 'اشتراک و دسترسی', permission: 'access' },
  { path: '/admin/qr', label: 'کیوآر صندلی‌ها', permission: 'qr' },
  { path: '/admin/staff', label: 'کارمندان', permission: 'staff' },
  { path: '/', label: 'منوی مشتری', permission: null },
]

/**
 * The panel: a staff member signs in with their own account and sees only the sections their role allows. They
 * land on the first of them (a barista on orders, a storekeeper on the store, an accountant on accounts). When the
 * session ends anywhere (signed out, password changed, account turned off), the sign-in comes back.
 */
export default function AdminLayout() {
  const [session, setSession] = useState<AdminSession | null>(null)
  const [checking, setChecking] = useState(Boolean(getAdminToken()))
  const [department, setDepartment] = useState<Department | null>(null)
  const role = session?.staff.role
  const access = session?.staff.access
  const fixedDepartment = access?.department === 'all' ? null : access?.department
  const [calendarDay, setCalendarDay] = useState(tehranDate)
  // Live notice of a customer's new order, on any admin section, with a bell from sound.ts.
  const [orderAlerts, setOrderAlerts] = useState<{ id: string; text: string }[]>([])
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => () => setAdminDepartment(null), [])

  // Who this device is signed in as (a token from before roles is no longer accepted and leads to sign-in).
  useEffect(() => {
    if (!getAdminToken()) return
    adminMe()
      .then(setSession)
      .catch(() => {
        clearAdminToken()
        setSession(null)
      })
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    const ended = () => {
      setSession(null)
      setAdminDepartment(null)
      setDepartment(null)
      setOrderAlerts([])
    }
    window.addEventListener(ADMIN_AUTH_EVENT, ended)
    return () => window.removeEventListener(ADMIN_AUTH_EVENT, ended)
  }, [])

  // Re-read the server's rules when the owner changes access, and clear yesterday's data at midnight.
  useEffect(() => {
    if (!session) return
    let active = true
    const refresh = async () => {
      setCalendarDay(tehranDate())
      try {
        const next = await adminMe()
        if (active && (session.staff.role !== next.staff.role ||
            JSON.stringify(session.staff.access) !== JSON.stringify(next.staff.access))) {
          setAdminDepartment(null)
          setDepartment(null)
          setOrderAlerts([])
          setSession(next)
        }
      } catch { /* An expired session is handled by ADMIN_AUTH_EVENT. */ }
    }
    const timer = window.setInterval(refresh, 60000)
    const midnight = Date.parse(tehranDate() + 'T00:00:00+03:30') + 86400000
    const reset = window.setTimeout(() => {
      setCalendarDay(tehranDate())
      setOrderAlerts([])
    }, Math.max(100, midnight - Date.now() + 50))
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      clearInterval(timer)
      clearTimeout(reset)
      window.removeEventListener('focus', refresh)
    }
  }, [session, calendarDay])

  // The browser only plays sound after a tap or key press, so the first one in the panel wakes the audio.
  useAudioUnlock()
  useNewOrderEvents(({ order }) => {
    if (department && order.departments && !order.departments.includes(department)) return
    playSound('order')
    const seat = order.seat ? ` · صندلی ${order.seat}` : ''
    const name = order.customerName || ''
    const text = 'سفارش جدید' + seat + (name ? ` · ${name}` : '')
    setOrderAlerts((prev) => {
      const next = [...prev.filter((a) => a.id !== order.id), { id: order.id, text }]
      document.title = '(' + next.length + ') سفارش جدید - کافه پلنبی'
      return next
    })
  })

  const allowed = SECTIONS.filter((s) => s.permission === null || session?.permissions.includes(s.permission))
  const hasOrderAlerts = orderAlerts.length > 0
  useEffect(() => {
    if (!hasOrderAlerts) return
    const timer = window.setInterval(() => playSound('order'), 3000)
    return () => window.clearInterval(timer)
  }, [hasOrderAlerts])

  // The section on screen; a deeper address still counts as its section.
  const current =
    SECTIONS.filter((s) => s.path !== '/' && (pathname === s.path || pathname.startsWith(`${s.path}/`)))
      .sort((a, b) => b.path.length - a.path.length)[0]?.path ?? '/admin'
  const home = allowed.find((s) => s.path !== '/')?.path ?? '/'
  const currentAllowed = allowed.some((s) => s.path === current)

  // A section this role does not have: to the role's first one instead.
  useEffect(() => {
    if (session && !currentAllowed) navigate(home, { replace: true })
  }, [session, currentAllowed, home, navigate])

  async function handleLogout() {
    try {
      await adminLogout()
    } catch {
      // Signed out on this device either way.
    }
    clearAdminToken()
    setAdminDepartment(null)
    setDepartment(null)
    setSession(null)
    navigate('/admin')
  }

  if (checking) return <p className="empty">در حال بارگذاری…</p>
  if (!session) {
    return (
      <AdminLogin
        onSuccess={(next) => {
          setSession(next)
          const first = SECTIONS.find((s) => s.path !== '/' && s.permission && next.permissions.includes(s.permission))
          navigate(first?.path ?? '/admin', { replace: true })
        }}
      />
    )
  }

  return (
    <AdminAccessContext.Provider value={{ staff: session.staff, permissions: session.permissions }}>
      <div className={current === '/admin' ? 'admin-page orders-page' : 'admin-page'}>
        <AdminAppBar
          onLogout={handleLogout}
          sections={allowed}
          current={current}
          onPick={(path) => navigate(path)}
          who={`${session.staff.name} · ${session.staff.roleLabel}`}
        />
        <div className="app-shell admin-body">
          {(role === 'owner' || access?.department === 'all') && current !== '/admin/recommendations' && (
            <label className="admin-department">
              <span>بخش مدیریت</span>
              <select className="skill-input" value={department ?? ''} onChange={(event) => {
                const selected = (event.target.value || null) as Department | null
                setAdminDepartment(selected)
                setDepartment(selected)
                setOrderAlerts([])
                document.title = 'کافه پلنبی'
              }}>
                <option value="">همه بخش‌ها</option>
                <option value="bar">{departmentLabels.bar}</option>
                <option value="kitchen">{departmentLabels.kitchen}</option>
              </select>
            </label>
          )}
          {fixedDepartment && <p className="admin-department">{departmentLabels[fixedDepartment]}</p>}
          {access?.days ? <p className="muted-line">{access.days === 1 ? 'فقط امروز' : access.days.toLocaleString('fa-IR') + ' روز اخیر'} · به وقت تهران</p> : null}
          {currentAllowed && <Outlet key={JSON.stringify([department, access, role, access?.days && calendarDay])} />}
        </div>

        {orderAlerts.length > 0 && (
          <div className="order-alerts" role="status" aria-live="polite">
            {orderAlerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                className="order-alert order-alert-active"
                onClick={() => {
                  setOrderAlerts((curr) => curr.filter((a) => a.id !== alert.id))
                  if (orderAlerts.length === 1) document.title = 'کافه پلنبی'
                }}
              >
                <span className="order-alert-icon" aria-hidden="true">✌️</span>
                <span className="order-alert-text">{alert.text}</span>
                <span className="order-alert-dismiss" aria-hidden="true">بستن ✕</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </AdminAccessContext.Provider>
  )
}
