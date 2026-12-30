import { createContext, useContext, useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  adminCreateStaff,
  adminFetchAudit,
  adminFetchStaff,
  adminUpdateStaff,
  type RoleOption,
  type StaffLogEntry,
  type StaffMember,
  type StaffAccess,
  type StaffRole,
} from '../api'
import { useAdminAccess } from '../components/AdminAccess'
import StaffSessions from '../components/StaffSessions'
import { formatDate, formatTime } from '../utils'
import { latinInput } from '../latinKeys'

/** What each section of the panel is called, for the roles' summaries. */
const PERMISSION_LABEL: Record<string, string> = {
  'orders.view': 'دیدن سفارش‌ها',
  'orders.edit': 'تغییر وضعیت سفارش',
  'orders.payment': 'ثبت پرداخت سفارش',
  'orders.cancelReady': 'لغو سفارش آماده',
  'menu.view': 'دیدن منو',
  'menu.edit': 'ویرایش منو',
  'inventory.view': 'دیدن انبار',
  'inventory.receive': 'ورود کالا',
  'inventory.manage': 'مدیریت انبار و دستور تهیه',
  'accounting.view': 'حسابداری و تعداد سفارش',
  'revenue.view': 'گزارش درآمد',
  'profit.view': 'گزارش سود',
  'history.view': 'نمودارهای تاریخی',
  'expenses.view': 'دیدن هزینه‌ها',
  expenses: 'ثبت و حذف هزینه‌ها',
  'stats.reset': 'صفر کردن آمار فروش',
  xp: 'امتیاز فعالیت‌ها',
  missions: 'ماموریت‌ها',
  'salaries.view': 'دیدن حقوق',
  'salaries.edit': 'تغییر حقوق',
  qr: 'کیوآر صندلی‌ها',
  campaigns: 'تبلیغات',
  community: 'مهارت، پروژه، دعوت',
  reports: 'گزارش کاربران',
  emails: 'ایمیل و پیامک',
  access: 'اشتراک و دسترسی',
  staff: 'کارمندان',
}

/**
 * Owner: the café's staff accounts and the log of what they changed (product owner, 2026-11-22). Each account has
 * a role (what it may do in the panel), can get a new password (which signs it out everywhere), and can be turned
 * off. The café always keeps one active owner; the server enforces that too.
 */
export default function AdminStaffPage() {
  const { staff: me } = useAdminAccess()
  const [tab, setTab] = useState<'staff' | 'sessions' | 'log'>('staff')
  const [people, setPeople] = useState<StaffMember[] | null>(null)
  const [rules, setRules] = useState<Rules>({ configurable: [], requires: {} })
  const [roles, setRoles] = useState<RoleOption[]>([])
  const [log, setLog] = useState<StaffLogEntry[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await adminFetchStaff()
      setPeople(r.staff)
      setRoles(r.roles)
      setRules({ configurable: r.configurable, requires: r.requires })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (tab !== 'log') return
    adminFetchAudit().then(
      (r) => setLog(r.entries),
      (e) => setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود'),
    )
  }, [tab])

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
      setNotice(done)
      await load()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
      return false
    } finally {
      setBusy(false)
    }
  }

  const roleLabel = (id: string) => roles.find((r) => r.id === id)?.label || id
  // Active accounts first, then by name.
  const sorted = [...(people || [])].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'fa'),
  )

  return (
    <AccessRules.Provider value={rules}>
    <div className="campaigns-page staff-page">
      <div className="cats admin-menu-cats" role="tablist">
        <button type="button" className={`cat-btn${tab === 'staff' ? ' active' : ''}`} onClick={() => setTab('staff')}>
          کارمندان
        </button>
        <button
          type="button"
          className={`cat-btn${tab === 'sessions' ? ' active' : ''}`}
          onClick={() => setTab('sessions')}
        >
          نشست‌ها
        </button>
        <button type="button" className={`cat-btn${tab === 'log' ? ' active' : ''}`} onClick={() => setTab('log')}>
          گزارش فعالیت
        </button>
      </div>
      {tab !== 'sessions' && error && <p className="error-text">{error}</p>}
      {tab !== 'sessions' && notice && <p className="compose-feedback">{notice}</p>}

      {tab === 'sessions' ? (
        <StaffSessions />
      ) : tab === 'log' ? (
        !log ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : log.length === 0 ? (
          <p className="empty">هنوز فعالیتی ثبت نشده.</p>
        ) : (
          <ul className="stock-moves">
            {log.map((e) => (
              <li key={e.id}>
                <div>
                  <strong>{e.action}</strong>
                  <span>{e.detail || ' '}</span>
                </div>
                <div className="stock-move-amount">
                  <strong>{e.name}</strong>
                  <span>
                    {e.roleLabel} · {formatDate(e.at)} {formatTime(e.at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          <div className="inventory-tools">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
              {adding ? 'بستن' : '+ کارمند جدید'}
            </button>
          </div>
          {adding && (
            <NewStaffForm
              roles={roles}
              busy={busy}
              onCancel={() => setAdding(false)}
              onSubmit={async (input) => {
                if (await run(() => adminCreateStaff(input), `حساب ${input.name} ساخته شد`)) setAdding(false)
              }}
            />
          )}

          {!people ? (
            <p className="empty">در حال بارگذاری…</p>
          ) : (
            <div className="campaign-list inventory-list">
              {sorted.map((person) => {
                const isMe = person.id === me?.id
                return (
                  <article key={person.id} className={`campaign-card staff-card${person.active ? '' : ' off'}`}>
                    <header>
                      <strong>
                        {person.name}
                        {isMe && <span className="staff-me"> (شما)</span>}
                      </strong>
                      <span className={`inventory-badge${person.role === 'owner' ? ' out' : ' muted'}`}>
                        {roleLabel(person.role)}
                      </span>
                    </header>
                    <p className="inventory-meta">
                      <bdi dir="ltr">@{person.username}</bdi>
                      {' · '}
                      {!person.active
                        ? 'غیرفعال'
                        : !person.loginEnabled
                          ? 'بدون رمز ورود (رمز بگذارید)'
                          : person.lastLoginAt
                            ? `آخرین ورود: ${formatDate(person.lastLoginAt)}`
                            : 'هنوز وارد نشده'}
                    </p>
                    {person.access && <p className="inventory-meta">{departmentNames[person.access.department]} · {ranges[person.access.days]}</p>}
                    {editing === person.id ? (
                      <EditStaffForm
                        person={person}
                        roles={roles}
                        isMe={isMe}
                        busy={busy}
                        onCancel={() => setEditing(null)}
                        onSubmit={async (patch) => {
                          if (await run(() => adminUpdateStaff(person.id, patch), 'ذخیره شد')) setEditing(null)
                        }}
                      />
                    ) : (
                      <div className="proposal-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => setEditing(person.id)}
                        >
                          ویرایش / دسترسی / رمز
                        </button>
                        {!isMe && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              const next = !person.active
                              if (!next && !confirm(`حساب ${person.name} غیرفعال شود؟ از همهٔ دستگاه‌ها خارج می‌شود.`)) return
                              run(() => adminUpdateStaff(person.id, { active: next }), next ? 'فعال شد' : 'غیرفعال شد')
                            }}
                          >
                            {person.active ? 'غیرفعال کردن' : 'فعال کردن'}
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          <section className="campaign-form staff-roles">
            <h2>نقش‌ها و دسترسی‌ها</h2>
            {roles.map((r) => (
              <div key={r.id} className="staff-role">
                <strong>{r.label}</strong>
                <span>{r.permissions.map((p) => PERMISSION_LABEL[p] || p).join('، ')}</span>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
    </AccessRules.Provider>
  )
}

type Rules = { configurable: string[]; requires: Record<string,string> }
const AccessRules = createContext<Rules>({ configurable: [], requires: {} })
const ranges = { 1: 'فقط امروز', 7: '۷ روز اخیر', 30: '۳۰ روز اخیر', 0: 'کل تاریخچه' }
const departmentNames = { bar: 'کافی‌شاپ و بار', kitchen: 'آشپزخانه و غذا', all: 'هر دو بخش' }

function AccessFields({ access, update }: { access?: StaffAccess; update: (access: StaffAccess) => void }) {
  const { configurable, requires } = useContext(AccessRules)
  if (!access) return null
  function toggle(permission: string, enabled: boolean, current: StaffAccess) {
    const selected = new Set(current.permissions)
    if (enabled) {
      for (let p = permission; p; p = requires[p]) selected.add(p)
    } else {
      selected.delete(permission)
      for (const p of configurable) if (requires[p] && !selected.has(requires[p])) selected.delete(p)
    }
    update({ ...current, permissions: [...selected] })
  }
  return <fieldset className="staff-access">
    <legend>محدوده دسترسی</legend>
    <label>بخش
      <select className="skill-input" value={access.department}
        onChange={e => update({ ...access, department: e.target.value as StaffAccess['department'] })}>
        {Object.entries(departmentNames).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <label>بازه زمانی
      <select className="skill-input" value={access.days}
        onChange={e => update({ ...access, days: Number(e.target.value) as StaffAccess['days'] })}>
        {([1,7,30,0] as const).map(n => <option key={n} value={n}>{ranges[n]}</option>)}
      </select>
    </label>
    <small>روز از نیمه‌شب تهران آغاز می‌شود. سفارش‌های باز دیروز تا زمان تکمیل در صف می‌مانند.</small>
    <div>{configurable.map(p => {
      const locked = p === 'history.view' && access.days === 1
      return <label key={p}>
        <input type="checkbox" disabled={locked} checked={!locked && access.permissions.includes(p)}
          onChange={e => toggle(p, e.target.checked, access)} />
        {PERMISSION_LABEL[p]}
      </label>
    })}</div>
    <small>دسترسی به سفارش‌ها شامل مبلغ هر فاکتور است. سود ماهانه فقط با کل تاریخچه و مجوز گزارش درآمد و سود نمایش داده می‌شود.</small>
    {!access.permissions.length && <p className="error-text">حداقل یک دسترسی را انتخاب کنید</p>}
  </fieldset>
}

function NewStaffForm({
  roles,
  busy,
  onSubmit,
  onCancel,
}: {
  roles: RoleOption[]
  busy: boolean
  onSubmit: (input: { access?: StaffAccess; name: string; username: string; role: StaffRole; password: string }) => void
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<StaffRole>('barista')
  const [custom, setCustom] = useState<StaffAccess>()
  const access = custom ?? roles.find(r => r.id === role)?.access ?? undefined
  const [password, setPassword] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    onSubmit({ access, name: name.trim(), username: username.trim().toLowerCase(), role, password })
  }

  return (
    <form className="campaign-form inventory-form" onSubmit={submit}>
      <label>
        <span>نام</span>
        <input className="skill-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
      </label>
      <label>
        <span>نام کاربری (انگلیسی)</span>
        <input
          className="skill-input"
          value={username}
          onChange={latinInput(setUsername)}
          dir="ltr"
          autoCapitalize="none"
          spellCheck={false}
          pattern="[a-zA-Z0-9._\-]{3,24}"
          placeholder="ali.barista"
          required
        />
      </label>
      <RoleSelect roles={roles} value={role} onChange={r => { setRole(r); setCustom(undefined) }} />
      <AccessFields access={access} update={setCustom} />
      <label>
        <span>رمز (حداقل ۸ حرف)</span>
        <input
          className="skill-input"
          type="text"
          value={password}
          onChange={latinInput(setPassword)}
          dir="ltr"
          minLength={8}
          autoComplete="new-password"
          required
        />
      </label>
      <div className="proposal-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {busy ? '…' : 'ساختن حساب'}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  )
}

function EditStaffForm({
  person,
  roles,
  isMe,
  busy,
  onSubmit,
  onCancel,
}: {
  person: StaffMember
  roles: RoleOption[]
  isMe: boolean
  busy: boolean
  onSubmit: (patch: Partial<{ name: string; role: StaffRole; password: string; access: StaffAccess }>) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(person.name)
  const [role, setRole] = useState<StaffRole>(person.role)
  const [custom, setCustom] = useState<StaffAccess>()
  const access = custom ?? (role === person.role ? person.access : roles.find(r => r.id === role)?.access) ?? undefined
  const [password, setPassword] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const patch: Partial<{ name: string; role: StaffRole; password: string; access: StaffAccess }> = {}
    if (name.trim() !== person.name) patch.name = name.trim()
    if (role !== person.role) patch.role = role
    if (access && (custom || role !== person.role)) patch.access = access
    if (password) patch.password = password
    onSubmit(patch)
  }

  return (
    <form className="campaign-form inventory-form" onSubmit={submit}>
      <label>
        <span>نام</span>
        <input className="skill-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
      </label>
      <RoleSelect roles={roles} value={role} onChange={r => { setRole(r); setCustom(undefined) }} />
      <AccessFields access={access} update={setCustom} />
      <label>
        <span>{person.loginEnabled ? 'رمز جدید (اختیاری)' : 'رمز ورود (لازم برای ورود)'}</span>
        <input
          className="skill-input"
          type="text"
          value={password}
          onChange={latinInput(setPassword)}
          dir="ltr"
          minLength={8}
          autoComplete="new-password"
          placeholder="حداقل ۸ حرف"
        />
      </label>
      {password && (
        <p className="inventory-meta">
          {isMe ? 'از دستگاه‌های دیگرتان خارج می‌شوید.' : `${person.name} از همهٔ دستگاه‌ها خارج می‌شود.`}
        </p>
      )}
      <div className="proposal-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {busy ? '…' : 'ذخیره'}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  )
}

function RoleSelect({ roles, value, onChange }: { roles: RoleOption[]; value: StaffRole; onChange: (r: StaffRole) => void }) {
  return (
    <label>
      <span>نقش</span>
      <select className="skill-input" value={value} onChange={(e) => onChange(e.target.value as StaffRole)}>
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ))}
      </select>
    </label>
  )
}
