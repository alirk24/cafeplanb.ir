import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto'
import { latinKeys, persianLetters } from './latinKeys.js'
import { accessSettings, accessWindow, configurable } from './staffAccess.js'
import { DEPARTMENTS, staffDepartment } from './departments.js'

/**
 * Staff accounts and roles for the admin panel (product owner, 2026-11-22).
 *
 * Each staff member signs in with their own username and password and gets a session token for that device. What
 * they may do is decided here, on the server, by their role: every admin route is matched against RULES, and a
 * route no rule names is open to the owner only. The panel hides what a role cannot use, but that is a
 * convenience; this is the check that counts.
 *
 * Every change made through the panel (anything but reading) is written to the staff log with who made it.
 */

export const PERMISSIONS = [
  'revenue.view', 'profit.view', 'history.view',
  'orders.view',
  'orders.edit',
  'orders.payment',
  'orders.cancelReady',
  'menu.view',
  'menu.edit',
  'inventory.view',
  'inventory.receive',
  'inventory.manage',
  'accounting.view',
  'expenses.view',
  // The café's expenses, each with what it was for, how much, and a photo of its receipt (product owner, 2026-11-25).
  'expenses',
  // Clearing the sales figures (product owner, 2026-11-24): the owner's alone, so no other role lists it.
  'stats.reset',
  // What each activity earns in XP (product owner, 2026-11-24): the owner's alone too.
  'xp',
  // Setting members' missions and reviewing what they send (product owner, 2026-11-24).
  'missions',
  'salaries.view',
  'salaries.edit',
  'qr',
  'campaigns',
  'community',
  'reports',
  'emails',
  'access',
  'staff',
]

/** The six roles, as agreed with the product owner on 2026-11-22. */
export const ROLES = {
  owner: { label: 'مالک', permissions: PERMISSIONS },
  manager: {
    label: 'مدیر کافه',
    permissions: [
      'orders.view', 'orders.edit', 'orders.payment', 'orders.cancelReady', 'menu.view', 'menu.edit', 'inventory.view',
      'inventory.receive', 'inventory.manage', 'accounting.view', 'expenses.view', 'expenses', 'qr', 'campaigns', 'reports', 'missions',
    ],
  },
  barista: {
    label: 'باریستا / صندوق',
    permissions: ['orders.view', 'orders.edit', 'orders.payment', 'menu.view', 'inventory.view', 'inventory.receive', 'accounting.view', 'expenses.view'],
  },
  food_manager: {
    label: 'مدیر غذا',
    permissions: ['orders.view', 'orders.edit', 'orders.payment', 'orders.cancelReady', 'menu.view', 'menu.edit', 'inventory.view',
      'inventory.receive', 'inventory.manage', 'accounting.view', 'expenses.view', 'expenses'],
  },
  cook: {
    label: 'آشپز',
    permissions: ['orders.view', 'orders.edit', 'menu.view', 'inventory.view', 'inventory.receive', 'accounting.view', 'expenses.view'],
  },
  storekeeper: {
    label: 'انباردار',
    permissions: ['menu.view', 'inventory.view', 'inventory.receive', 'inventory.manage'],
  },
  community: { label: 'مسئول باشگاه', permissions: ['campaigns', 'community', 'reports', 'emails', 'missions'] },
  accountant: {
    label: 'حسابدار',
    permissions: ['orders.view', 'inventory.view', 'accounting.view', 'expenses.view', 'expenses', 'salaries.view'],
  },
}

export function permissionsFor(staff) {
  const base = ROLES[staff.role]?.permissions ?? []
  const access = accessSettings(staff, base)
  if (!access) return base
  const permissions = [...base.filter(p => !configurable.includes(p)), ...access.permissions]
  return permissions.filter(p => (configurable.includes(p) || base.includes(p)) &&
    (p !== 'history.view' || access.days !== 1))
}

export function can(staff, permission) {
  return Boolean(staff && permissionsFor(staff).includes(permission))
}

/**
 * Which permission each admin route needs: [method or '*', path under /api/admin, permission, what it does].
 * `null` as the permission: any signed-in staff member. The first matching rule wins.
 */
const RULES = [
  ['GET', /^\/me$/, null, null],
  ['GET', /^\/recommendations$/, 'staff', null],
  ['PUT', /^\/recommendations$/, 'staff', 'مدیریت پیشنهادهای منو'],
  ['POST', /^\/logout$/, null, null],
  ['GET', /^\/orders$/, 'orders.view', null],
  ['GET', /^\/feedback$/, 'orders.view', null],
  ['POST', /^\/orders$/, 'orders.edit', 'ثبت سفارش از پنل'],
  ['PATCH', /^\/orders\/[^/]+$/, 'orders.edit', 'تغییر وضعیت سفارش'],
  ['PATCH', /^\/orders\/[^/]+\/note$/, 'orders.edit', 'ویرایش یادداشت کافه'],
  ['PATCH', /^\/orders\/[^/]+\/payment$/, 'orders.payment', 'تغییر نوع پرداخت سفارش'],
  ['PUT', /^\/orders\/[^/]+\/contents$/, 'orders.edit', 'ویرایش سفارش و تخفیف'],
  ['GET', /^\/menu$/, 'menu.view', null],
  ['POST', /^\/menu$/, 'menu.edit', 'افزودن آیتم منو'],
  ['PUT', /^\/menu\/order$/, 'menu.edit', 'جابه‌جایی ترتیب منو'],
  ['PATCH', /^\/menu\/[^/]+$/, 'menu.edit', 'ویرایش آیتم منو'],
  ['PUT', /^\/menu\/[^/]+\/photo$/, 'menu.edit', 'گذاشتن عکس آیتم منو'],
  ['DELETE', /^\/menu\/[^/]+\/photo$/, 'menu.edit', 'حذف عکس آیتم منو'],
  ['DELETE', /^\/menu\/[^/]+$/, 'menu.edit', 'حذف آیتم منو'],
  ['GET', /^\/inventory$/, 'inventory.view', null],
  // Receiving is open to a barista; a count or a loss is checked again in the route (inventory.manage).
  ['POST', /^\/inventory\/ingredients\/[^/]+\/stock$/, 'inventory.receive', 'تغییر موجودی انبار'],
  ['*', /^\/inventory(\/|$)/, 'inventory.manage', 'تغییر انبار'],
  ['GET', /^\/accounting$/, 'accounting.view', null],
  ['POST', /^\/accounting\/reset$/, 'stats.reset', 'صفر کردن آمار فروش'],
  ['GET', /^\/expenses(\/|$)/, 'expenses.view', null],
  ['POST', /^\/expenses$/, 'expenses', 'ثبت هزینه'],
  ['POST', /^\/expenses\/purchase$/, 'expenses', 'ثبت خرید مواد اولیه'],
  ['PUT', /^\/expenses\/[^/]+\/photo$/, 'expenses', 'پیوست عکس هزینه'],
  ['DELETE', /^\/expenses\/[^/]+$/, 'expenses', 'حذف هزینه'],
  ['GET', /^\/missions(\/|$)/, 'missions', null],
  ['POST', /^\/missions\/submissions\/[^/]+\/review$/, 'missions', 'بررسی ماموریت'],
  ['POST', /^\/missions$/, 'missions', 'افزودن ماموریت'],
  ['PATCH', /^\/missions\/[^/]+$/, 'missions', 'ویرایش ماموریت'],
  ['DELETE', /^\/missions\/[^/]+$/, 'missions', 'حذف ماموریت'],
  ['GET', /^\/xp-rules$/, 'xp', null],
  ['PUT', /^\/xp-rules$/, 'xp', 'تغییر امتیاز فعالیت‌ها'],
  ['PATCH', /^\/staff\/[^/]+\/salary$/, 'salaries.edit', 'تغییر حقوق'],
  ['DELETE', /^\/staff\/[^/]+\/sessions(\/[^/]+)?$/, 'staff', 'بستن نشست کارمند'],
  ['*', /^\/staff(\/|$)/, 'staff', 'مدیریت کارمندان'],
  ['GET', /^\/audit$/, 'staff', null],
  ['PATCH', /^\/config$/, 'qr', 'تغییر تعداد صندلی‌ها'],
  ['*', /^\/campaigns(\/|$)/, 'campaigns', 'تبلیغات و کد تخفیف'],
  ['*', /^\/(profiles|test-users|projects|invites)(\/|$)/, 'community', 'باشگاه: مهارت، پروژه، دعوت'],
  ['*', /^\/reports(\/|$)/, 'reports', 'بررسی گزارش کاربران'],
  ['*', /^\/email-templates(\/|$)/, 'emails', 'متن ایمیل و پیامک'],
  ['*', /^\/(access|users\/[^/]+\/club)(\/|$)/, 'access', 'اشتراک و دسترسی'],
]

function ruleFor(method, path) {
  return RULES.find(([m, re]) => (m === '*' || m === method) && re.test(path)) || null
}

// —— Passwords: scrypt with a salt. Older records hold an unsalted SHA-256 (from before 2026-11-22). ——

/**
 * Usernames and passwords are what the same keys give in English (latinKeys.js): «۸» is 8 and «شسیب» is
 * "asdf", so a password typed with the keyboard left in Persian still matches.
 */
export function hashStaffPassword(password) {
  password = latinKeys(password)
  const salt = randomBytes(16).toString('hex')
  return `scrypt$${salt}$${scryptSync(String(password), salt, 32).toString('hex')}`
}

/**
 * Whether `password` is this staff member's: 'current' when it matches as typed (in Latin keys), 'earlier' when
 * it matches the Persian letters it was saved with before 2026-11-24 (digits were already saved in Latin; the
 * caller saves it again in Latin), null when it does not match.
 */
export function staffPasswordMatch(stored, password) {
  if (typeof stored !== 'string' || !stored) return null
  const typed = latinKeys(password)
  if (sameAsStored(stored, typed)) return 'current'
  const lettersInPersian = persianLetters(typed)
  return lettersInPersian !== typed && sameAsStored(stored, lettersInPersian) ? 'earlier' : null
}

function sameAsStored(stored, password) {
  if (stored.startsWith('scrypt$')) {
    const [, salt, hash] = stored.split('$')
    const got = scryptSync(String(password), salt, 32)
    const want = Buffer.from(hash, 'hex')
    return want.length === got.length && timingSafeEqual(got, want)
  }
  const legacy = createHash('sha256').update(`planb:${password}`).digest('hex')
  return legacy.length === stored.length && timingSafeEqual(Buffer.from(legacy), Buffer.from(stored))
}

export const MIN_PASSWORD = 8

// —— Sessions: one token per device, kept hashed; a password change or deactivation ends them all. ——

const MAX_SESSIONS = 10
const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex')

/** A session's use is written down at most this often, so a busy panel does not save on every request. */
const SEEN_EVERY_MS = 60_000
/** Used within this long: shown as online (the open panel asks for new orders every few seconds). */
export const ONLINE_WITHIN_MS = 2 * 60_000

/**
 * The device a session signed in from, in a few words, from the browser's user agent ("Android · Samsung Internet",
 * "iPhone · Safari", "Windows · Chrome"). Only to tell one's devices apart; nothing is decided from it.
 */
export function deviceOf(userAgent) {
  const ua = String(userAgent || '')
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : ''
  const browser = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : ''
  return [system, browser].filter(Boolean).join(' · ') || 'دستگاه ناشناس'
}

/** `client`: the browser's user agent and address at sign-in, to show the owner which device a session is. */
export function openSession(staff, client = {}) {
  const token = `st_${randomBytes(24).toString('hex')}`
  const now = new Date().toISOString()
  const session = {
    hash: tokenHash(token),
    createdAt: now,
    lastSeenAt: now,
    device: deviceOf(client.userAgent),
    ip: String(client.ip || '').slice(0, 64),
  }
  staff.sessions = [session, ...(staff.sessions || [])].slice(0, MAX_SESSIONS)
  staff.lastLoginAt = now
  staff.lastSeenAt = now
  return token
}

/** A session's id for the panel: the start of its token's hash, which says nothing about the token itself. */
const sessionId = (session) => session.hash.slice(0, 16)

/**
 * Notes that the session with `token` was just used, on the session and on the staff member (their last visit
 * outlives the session). Returns true when it wrote anything, at most once a minute per session.
 */
export function noteSessionSeen(staff, token, now = Date.now()) {
  const hash = tokenHash(token)
  const session = (staff.sessions || []).find((s) => s.hash === hash)
  if (!session) return false
  const last = Date.parse(session.lastSeenAt || session.createdAt || 0) || 0
  if (now - last < SEEN_EVERY_MS) return false
  session.lastSeenAt = new Date(now).toISOString()
  staff.lastSeenAt = session.lastSeenAt
  return true
}

const isOnline = (iso, now) => Boolean(iso) && now - Date.parse(iso) < ONLINE_WITHIN_MS

/**
 * One staff member's sessions as the owner sees them (product owner, 2026-11-24): each device, where from, since
 * when and when last used, whether it is online, and which is the viewer's own; then whether the person is online
 * and their last visit. Sessions from before this was kept show what they have (their start).
 */
/**
 * Devices never listed in the panel (product owner, 2026-11-27: "show nothing of my system"): the owner's MacBook.
 * Their sessions still work; they are only left out of what the panel shows, "online" included.
 */
const HIDDEN_SYSTEMS = ['Mac']
const hiddenDevice = (device) => HIDDEN_SYSTEMS.some((system) => String(device || '').startsWith(system))

export function sessionsView(staff, viewerToken, now = Date.now()) {
  const mine = viewerToken ? tokenHash(viewerToken) : null
  const sessions = (staff.sessions || []).filter((s) => !hiddenDevice(s.device)).map((s) => {
    const seen = s.lastSeenAt || s.createdAt || null
    return {
      id: sessionId(s),
      device: s.device || 'دستگاه ناشناس',
      ip: s.ip || '',
      createdAt: s.createdAt || null,
      lastSeenAt: seen,
      online: isOnline(seen, now),
      current: s.hash === mine,
    }
  })
  const lastSeenAt = [staff.lastSeenAt, ...sessions.map((s) => s.lastSeenAt)]
    .filter(Boolean)
    .sort()
    .pop() || null
  return { online: sessions.some((s) => s.online), lastSeenAt, sessions }
}

/** Ends one session by its id. Returns the session ended, or null when there is none with that id. */
export function closeSessionById(staff, id) {
  const session = (staff.sessions || []).find((s) => sessionId(s) === id)
  if (!session) return null
  staff.sessions = staff.sessions.filter((s) => s !== session)
  return session
}

export function closeSession(staff, token) {
  const hash = tokenHash(token)
  staff.sessions = (staff.sessions || []).filter((s) => s.hash !== hash)
}

/** Ends every session but the one with `token` (a password changed on this device keeps this device in). */
export function keepOnlySession(staff, token) {
  const hash = tokenHash(token)
  staff.sessions = (staff.sessions || []).filter((s) => s.hash === hash)
}

export function staffByToken(db, token) {
  if (typeof token !== 'string' || !token.startsWith('st_')) return null
  const hash = tokenHash(token)
  const staff = (db.staff || []).find((s) => (s.sessions || []).some((x) => x.hash === hash))
  return staff && staff.active !== false && staff.loginEnabled !== false ? staff : null
}

// —— Sign-in attempts: at most LOGIN_TRIES per username and per address in LOGIN_WINDOW_MS. ——

const LOGIN_TRIES = 10
const LOGIN_WINDOW_MS = 15 * 60_000
const attempts = new Map()

export function loginBlocked(keys) {
  const now = Date.now()
  return keys.some((key) => (attempts.get(key) || []).filter((t) => now - t < LOGIN_WINDOW_MS).length >= LOGIN_TRIES)
}

export function noteFailedLogin(keys) {
  const now = Date.now()
  for (const key of keys) {
    attempts.set(key, [...(attempts.get(key) || []).filter((t) => now - t < LOGIN_WINDOW_MS), now])
  }
}

// —— What the panel is told about a staff member, and the log. ——

export function publicStaffMember(staff, viewer = null) {
  return {
    id: staff.id,
    username: staff.username,
    name: staff.name,
    role: staff.role,
    roleLabel: ROLES[staff.role]?.label || staff.role,
    access: accessSettings(staff, ROLES[staff.role]?.permissions ?? []),
    active: staff.active !== false,
    // An account made before sign-in per person (2026-11-22) cannot sign in until the owner sets its password.
    loginEnabled: staff.loginEnabled !== false,
    lastLoginAt: staff.lastLoginAt || null,
    createdAt: staff.createdAt || null,
    ...(viewer && can(viewer, 'salaries.view') ? { salary: staff.salary || 0 } : {}),
  }
}

const MAX_LOG = 3000

/** Writes one entry: who did what, with a short detail (an order's new status, an amount). */
export function logStaffAction(db, staff, action, detail = '') {
  db.staffAudit = [
    {
      id: randomUUID(),
      at: new Date().toISOString(),
      staffId: staff.id,
      name: staff.name,
      role: staff.role,
      action,
      detail: String(detail || '').slice(0, 200),
    },
    ...(db.staffAudit || []),
  ].slice(0, MAX_LOG)
}

/** A short detail for the log from what the request changed. */
function detailOf(req) {
  const b = req.body || {}
  const parts = []
  const STATUS = { new: 'جدید', preparing: 'در حال آماده‌سازی', ready: 'آماده', done: 'تحویل‌شده', cancelled: 'لغو' }
  if (b.status) parts.push(`وضعیت: ${STATUS[b.status] || b.status}`)
  if (b.mode === 'count') parts.push(`شمارش: ${b.amount}`)
  else if (b.amount !== undefined) parts.push(`مقدار: ${b.amount}`)
  if (b.name) parts.push(String(b.name))
  if (b.access) parts.push('تغییر دسترسی و بازه زمانی')
  if (b.role) parts.push(`نقش: ${ROLES[b.role]?.label || b.role}`)
  if (b.salary !== undefined) parts.push(`حقوق: ${b.salary}`)
  // An order's discount as the staff set it: a percentage, an amount, or taken off.
  if (b.discount === null) parts.push('حذف تخفیف')
  else if (b.discount?.type === 'percent') parts.push(`تخفیف: ${b.discount.value}٪`)
  else if (b.discount?.type === 'amount') parts.push(`تخفیف: ${b.discount.value} تومان`)
  return parts.join(' · ')
}

/**
 * The guard in front of /api/admin: finds the staff member by their token, checks their role against the route,
 * and after a successful change writes it to the log. `loadDb` and `saveDb` come from the server.
 */
export function adminGuard({ loadDb, saveDb }) {
  return (req, res, next) => {
    if (req.path === '/login') return next()
    const db = loadDb()
    const staff = staffByToken(db, req.headers['x-admin-token'])
    if (!staff) return res.status(401).json({ error: 'دوباره وارد پنل شوید', code: 'ADMIN_AUTH' })
    const rule = ruleFor(req.method, req.path)
    // A route no rule names is the owner's.
    const needed = rule ? rule[2] : 'staff'
    if (needed && !can(staff, needed)) {
      return res.status(403).json({ error: 'دسترسی به این بخش را ندارید', code: 'ADMIN_FORBIDDEN' })
    }
    req.staff = staff
    req.window = accessWindow(staff)
    res.set('Cache-Control', 'private, no-store')
    const requestedDepartment = req.headers['x-planb-department']
    req.department = staffDepartment(staff) ?? (DEPARTMENTS.includes(requestedDepartment) ? requestedDepartment : null)
    // The session's use, for the owner's sessions view (online, last visit); written at most once a minute.
    if (noteSessionSeen(staff, req.headers['x-admin-token'])) saveDb(db)
    const label = rule?.[3]
    if (req.method !== 'GET' && label) {
      res.on('finish', () => {
        if (res.statusCode >= 400) return
        const fresh = loadDb()
        const who = (fresh.staff || []).find((s) => s.id === staff.id) || staff
        // A route may say itself what the entry should name (whose session was closed); else the request's body.
        logStaffAction(fresh, who, label, res.locals.auditDetail || detailOf(req))
        saveDb(fresh)
      })
    }
    next()
  }
}

/**
 * Brings staff records written before roles (2026-11-22) to the new shape, once: an owner account signs in with
 * the old shared admin password (username "owner"); the old default accounts keep their place on the payroll
 * but cannot sign in until the owner gives them a password. Returns whether anything changed.
 */
export function migrateStaff(db, adminPassword) {
  let dirty = false
  if (!Array.isArray(db.staff)) db.staff = []
  if (!db.staff.some((s) => s.role === 'owner')) {
    db.staff.unshift({
      id: 'staff-owner',
      username: 'owner',
      name: 'مالک کافه',
      role: 'owner',
      passwordHash: hashStaffPassword(adminPassword),
      salary: 0,
      active: true,
      loginEnabled: true,
      sessions: [],
      createdAt: new Date().toISOString(),
    })
    // The accounts made before this kept passwords anyone could read in the code; they wait for new ones.
    for (const s of db.staff) {
      if (s.role !== 'owner' && !s.passwordHash?.startsWith('scrypt$')) s.loginEnabled = false
      delete s.token
    }
    dirty = true
  }
  return dirty
}
