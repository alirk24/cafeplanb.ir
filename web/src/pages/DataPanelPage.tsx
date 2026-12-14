import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ApiError, fetchPanelMembers, getPanelToken, panelLogin, panelLogout, setPanelToken, type PanelMember, type PanelSummary } from '../api'
import { formatPrice } from '../utils'

const PAGE_SIZE = 50
const fa = (n: number) => n.toLocaleString('fa-IR')

/** A date as the table shows it: the Persian calendar, short (۱۴۰۵/۰۹/۰۶); a dash for none. */
const dayFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: '2-digit', day: '2-digit' })
const timeFormat = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' })
const day = (iso: string | null) => (iso ? dayFormat.format(new Date(iso)) : '—')
const dayAndTime = (iso: string | null) => (iso ? `${dayFormat.format(new Date(iso))}، ${timeFormat.format(new Date(iso))}` : '—')

type SortKey = 'name' | 'createdAt' | 'lastSeen' | 'xp' | 'orders' | 'spent'
const lastSeen = (m: PanelMember) => m.lastSeenAt || m.lastLoginAt || ''

/** The columns the table can be sorted by, and how each compares. */
const SORTS: Record<SortKey, (a: PanelMember, b: PanelMember) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, 'fa'),
  createdAt: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)),
  lastSeen: (a, b) => lastSeen(a).localeCompare(lastSeen(b)),
  xp: (a, b) => a.xp - b.xp,
  orders: (a, b) => a.orders - b.orders,
  spent: (a, b) => a.spent - b.spent,
}

/**
 * The members' panel (product owner, 2026-11-27): its own page (/#/panel) and its own sign-in, apart from the
 * staff panel. Once in, the members' data as a table: what they come to at the top, then every member, to search
 * through and sort by any column with numbers or dates, a page at a time.
 */
export default function DataPanelPage() {
  const [signedIn, setSignedIn] = useState(() => Boolean(getPanelToken()))
  return signedIn ? <Members onSignOut={() => setSignedIn(false)} /> : <SignIn onIn={() => setSignedIn(true)} />
}

function SignIn({ onIn }: { onIn: () => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { token } = await panelLogin(username.trim(), password)
      setPanelToken(token)
      onIn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel-page panel-signin">
      <form className="panel-signin-card" onSubmit={submit}>
        <h1>پنل کاربران</h1>
        <p>پلن بی</p>
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="نام کاربری"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          required
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="رمز"
          autoComplete="current-password"
          dir="ltr"
          required
        />
        {error && <p className="error-text">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? '…' : 'ورود'}
        </button>
      </form>
    </div>
  )
}

function Members({ onSignOut }: { onSignOut: () => void }) {
  const [members, setMembers] = useState<PanelMember[] | null>(null)
  const [summary, setSummary] = useState<PanelSummary | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'createdAt', down: true })
  const [page, setPage] = useState(0)

  const load = useCallback(async () => {
    try {
      const data = await fetchPanelMembers()
      setMembers(data.members)
      setSummary(data.summary)
      setError('')
    } catch (e) {
      // The session ended (12 hours, or the server restarted): back to sign-in.
      if (e instanceof ApiError && e.code === 'PANEL_SIGNED_OUT') {
        setPanelToken(null)
        onSignOut()
        return
      }
      setError(e instanceof Error ? e.message : 'خواندن کاربران ناموفق بود')
    }
  }, [onSignOut])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => {
    if (!members) return []
    const q = query.trim().toLowerCase()
    const found = q
      ? members.filter((m) => `${m.name} ${m.contact} ${m.skills.join(' ')}`.toLowerCase().includes(q))
      : members
    const order = SORTS[sort.key]
    return [...found].sort((a, b) => (sort.down ? -order(a, b) : order(a, b)))
  }, [members, query, sort])
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  const onPage = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const sortBy = (key: SortKey) => {
    setSort((s) => (s.key === key ? { key, down: !s.down } : { key, down: key !== 'name' }))
    setPage(0)
  }
  const head = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => sortBy(key)}>
        {label}
        <span aria-hidden>{sort.key === key ? (sort.down ? ' ▼' : ' ▲') : ''}</span>
      </button>
    </th>
  )

  return (
    <div className="panel-page">
      <header className="panel-head">
        <div>
          <h1>پنل کاربران</h1>
          <p>پلن بی</p>
        </div>
        <div className="panel-head-actions">
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
            تازه‌سازی
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={async () => {
              await panelLogout().catch(() => undefined)
              onSignOut()
            }}
          >
            خروج
          </button>
        </div>
      </header>

      {error && <p className="error-text">{error}</p>}

      {summary && (
        <section className="panel-stats" aria-label="خلاصه">
          <div>
            <strong>{fa(summary.total)}</strong>
            <span>کل کاربران</span>
          </div>
          <div>
            <strong>{fa(summary.joinedThisWeek)}</strong>
            <span>عضو جدید این هفته</span>
          </div>
          <div>
            <strong>{fa(summary.activeThisWeek)}</strong>
            <span>فعال این هفته</span>
          </div>
          <div>
            <strong>{fa(summary.verified)}</strong>
            <span>شمارهٔ تأییدشده</span>
          </div>
          <div>
            <strong>{fa(summary.club)}</strong>
            <span>عضو کلاب</span>
          </div>
          <div>
            <strong>{formatPrice(summary.spent)}</strong>
            <span>مجموع خرید</span>
          </div>
        </section>
      )}

      <div className="panel-tools">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
          placeholder="جستجوی نام، شماره یا مهارت"
          aria-label="جستجو"
        />
        <span className="panel-count">{members ? `${fa(shown.length)} نفر` : ''}</span>
      </div>

      {!members ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : shown.length === 0 ? (
        <p className="empty">کاربری پیدا نشد.</p>
      ) : (
        <>
          <div className="panel-table-wrap">
            <table className="panel-table">
              <thead>
                <tr>
                  <th>#</th>
                  {head('name', 'نام')}
                  <th>شماره / ایمیل</th>
                  {head('createdAt', 'عضویت')}
                  {head('lastSeen', 'آخرین حضور')}
                  <th>مهارت</th>
                  {head('xp', 'امتیاز')}
                  <th>دعوت</th>
                  <th>کلاب تا</th>
                  {head('orders', 'سفارش')}
                  {head('spent', 'مجموع خرید')}
                  <th>پیامک</th>
                </tr>
              </thead>
              <tbody>
                {onPage.map((m, i) => (
                  <tr key={m.id}>
                    <td className="panel-num">{fa(page * PAGE_SIZE + i + 1)}</td>
                    <th scope="row" className="panel-name">
                      {m.name || '—'}
                      {m.seeded && <small> (نمونه)</small>}
                    </th>
                    <td dir="ltr" className="panel-contact">
                      {m.contact || '—'}
                      {m.verified && (
                        <span className="panel-verified" title="تأییدشده" aria-label="تأییدشده">
                          ✓
                        </span>
                      )}
                    </td>
                    <td>{day(m.createdAt)}</td>
                    <td>{dayAndTime(lastSeen(m) || null)}</td>
                    <td>{m.skills.join('، ') || '—'}</td>
                    <td className="panel-num">{fa(m.xp)}</td>
                    <td className="panel-num">{fa(m.invited)}</td>
                    <td>{day(m.clubUntil)}</td>
                    <td className="panel-num">{fa(m.orders)}</td>
                    <td className="panel-num">{m.spent ? formatPrice(m.spent) : '—'}</td>
                    <td>{m.sms ? 'روشن' : 'خاموش'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <nav className="panel-pages" aria-label="صفحه‌ها">
              <button className="btn btn-ghost btn-sm" type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                قبلی
              </button>
              <span>
                صفحهٔ {fa(page + 1)} از {fa(pages)}
              </span>
              <button className="btn btn-ghost btn-sm" type="button" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
                بعدی
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
