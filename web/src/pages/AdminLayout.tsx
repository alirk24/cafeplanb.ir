import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ADMIN_AUTH_EVENT, adminLogout, adminMe, clearAdminToken, getAdminToken, type AdminSession } from '../api'
import { useEffect, useState } from 'react'
import AdminLogin from './AdminLogin'
import AdminAppBar from '../components/AdminAppBar'
import { AdminAccessContext } from '../components/AdminAccess'
import { useNewOrderEvents } from '../realtime'
import { playSound, useAudioUnlock } from '../sound'

/**
 * The staff panel's sections, in the order the picker lists them, each with the permission it needs (staff.js on
 * the server holds the same rules and refuses the rest); the last leaves for the customer menu.
 */
export const SECTIONS: { path: string; label: string; permission: string | null }[] = [
  { path: '/admin', label: 'سفارش‌ها', permission: 'orders.view' },
  { path: '/admin/inventory', label: 'انبار', permission: 'inventory.view' },
  { path: '/admin/menu', label: 'منو', permission: 'menu.view' },
  { path: '/admin/accounting', label: 'حسابداری', permission: 'accounting.view' },
  { path: '/admin/expenses', label: 'هزینه‌ها', permission: 'expenses' },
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
  // Live notice of a customer's new order, on any admin section, with a bell from sound.ts.
  const [orderAlerts, setOrderAlerts] = useState<{ id: string; text: string }[]>([])
  // Keep ringing the alarm until the staff member dismisses every alert.
  const [alertSoundTimer, setAlertSoundTimer] = useState<number | null>(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()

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
    const ended = () => setSession(null)
    window.addEventListener(ADMIN_AUTH_EVENT, ended)
    return () => window.removeEventListener(ADMIN_AUTH_EVENT, ended)
  }, [])

  // The browser only plays sound after a tap or key press, so the first one in the panel wakes the audio.
  useAudioUnlock()
  useNewOrderEvents(({ order }) => {
    playSound('order')
    const seat = order.seat ? '\u0641\u06cc\u0631\u0634\u064a\u0634\u0647 \u0635\u0646\u062f\u0644\u06cc ' + order.seat : ''
    const name = order.customerName || ''
    const text = '\u0633\u0641\u0627\u0631\u0634 \u062c\u062f\u06cc\u062f' + seat + (name ? '\u0641\u0631\u062f\u0627 \u0646\u0627\u0645: ' + name : '')
    setOrderAlerts((prev) => {
      const next = [...prev.filter((a) => a.id !== order.id), { id: order.id, text, at: Date.now() }]
      document.title = '(' + next.length + ') \u0633\u0641\u0627\u0631\u0634 \u062c\u062f\u06cc\u062f - \u06a9\u0627\u0641\u0647 \u067e\u0644\u0646\u0628\u06cc'
      return next
    })
  })

  const allowed = SECTIONS.filter((s) => s.permission === null || session?.permissions.includes(s.permission))
  {/* Keep ringing the alarm while there are undismissed alerts. */}
  useEffect(() => {
  if (orderAlerts.length > 0 && alertSoundTimer === null) {
  const id = window.setInterval(() => playSound('order'), 3000)
  setAlertSoundTimer(id)
  }
  if (orderAlerts.length === 0 && alertSoundTimer !== null) {
  window.clearInterval(alertSoundTimer)
  setAlertSoundTimer(null)
  }
  }, [orderAlerts.length, alertSoundTimer])
  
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
      <div className="admin-page">
        <AdminAppBar
          onLogout={handleLogout}
          sections={allowed}
          current={current}
          onPick={(path) => navigate(path)}
          who={`${session.staff.name} · ${session.staff.roleLabel}`}
        />
        <div className="app-shell admin-body">{currentAllowed && <Outlet />}</div>

        {orderAlerts.length > 0 && (
          <div className="order-alerts" role="status" aria-live="polite">
            {orderAlerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                className="order-alert order-alert-active"
                onClick={() => {
                  setOrderAlerts((curr) => curr.filter((a) => a.id !== alert.id))
                  if (orderAlerts.length === 1) document.title = '\u06a9\u0627\u0641\u0647 \u067e\u0644\u0646\u0628\u06cc'
                }}
              >
                <span className="order-alert-icon" aria-hidden="true">\u270c\ufe0f</span>
                <span className="order-alert-text">{alert.text}</span>
                <span className="order-alert-dismiss" aria-hidden="true">\u0628\u0633\u062a\u0646 \u2715</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </AdminAccessContext.Provider>
  )
}
