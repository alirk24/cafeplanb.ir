import { useCallback, useEffect, useState } from 'react'
import { adminCloseStaffSessions, adminFetchStaffSessions, type StaffWithSessions } from '../api'
import { formatAgo, formatDate, formatTime } from '../utils'

/** Read again this often while the tab is open, so "online" follows who is using the panel. */
const REFRESH_MS = 15_000

const when = (iso: string | null) => (iso ? `${formatDate(iso)} ${formatTime(iso)}` : '—')

/**
 * The owner's view of the staff's sessions (product owner, 2026-11-24): for each person, online now or when they
 * were last here, and every device they are signed in on (where from, since when, last used), each of which can
 * be ended; or all of them at once. The owner's own device is marked and is not ended from here (signing out is).
 */
export default function StaffSessions() {
  const [people, setPeople] = useState<StaffWithSessions[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(
    () =>
      adminFetchStaffSessions().then(
        (r) => {
          setPeople(r.staff)
          setError('')
        },
        (e) => setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود'),
      ),
    [],
  )

  // Read at once, then every REFRESH_MS while the page is on screen.
  useEffect(() => {
    const first = window.setTimeout(load, 0)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, REFRESH_MS)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [load])

  async function close(person: StaffWithSessions, sessionId?: string) {
    setBusy(sessionId || person.id)
    setError('')
    setNotice('')
    try {
      const r = await adminCloseStaffSessions(person.id, sessionId)
      setNotice(
        sessionId
          ? `نشست ${person.name} بسته شد`
          : `${(r.closed ?? 0).toLocaleString('fa-IR')} نشست ${person.name} بسته شد`,
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بستن نشست ناموفق بود')
    } finally {
      setBusy('')
    }
  }

  if (!people) return error ? <p className="error-text">{error}</p> : <p className="empty">در حال بارگذاری…</p>

  return (
    <>
      {error && <p className="error-text">{error}</p>}
      {notice && <p className="compose-feedback">{notice}</p>}
      <div className="campaign-list inventory-list">
        {people.map((person) => {
          // Sessions this view can end: all but the owner's own device.
          const closable = person.sessions.filter((s) => !s.current)
          return (
            <article key={person.id} className={`campaign-card staff-card${person.active ? '' : ' off'}`}>
              <header>
                <strong>{person.name}</strong>
                <span className={`staff-presence${person.online ? ' online' : ''}`}>
                  {person.online ? 'آنلاین' : person.lastSeenAt ? `آخرین بازدید ${formatAgo(person.lastSeenAt)}` : 'هنوز وارد نشده'}
                </span>
              </header>
              <p>
                {person.roleLabel} · <bdi dir="ltr">@{person.username}</bdi>
                {!person.active ? ' · غیرفعال' : ''}
                {person.lastSeenAt ? ` · آخرین بازدید ${when(person.lastSeenAt)}` : ''}
              </p>

              {person.sessions.length === 0 ? (
                <p className="staff-session-none">الان در هیچ دستگاهی وارد نیست.</p>
              ) : (
                <ul className="staff-sessions">
                  {person.sessions.map((s) => (
                    <li key={s.id} className={s.online ? 'online' : ''}>
                      <div>
                        <strong>
                          {s.device}
                          {s.current && <span className="staff-me"> (همین دستگاه)</span>}
                        </strong>
                        <span>
                          {s.ip ? <bdi dir="ltr">{s.ip}</bdi> : null}
                          {s.ip ? ' · ' : ''}
                          ورود {when(s.createdAt)} · {s.online ? 'آنلاین' : `آخرین استفاده ${s.lastSeenAt ? formatAgo(s.lastSeenAt) : '—'}`}
                        </span>
                      </div>
                      {!s.current && (
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          disabled={Boolean(busy)}
                          onClick={() => close(person, s.id)}
                        >
                          {busy === s.id ? '…' : 'بستن'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {closable.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm staff-sessions-all"
                  disabled={Boolean(busy)}
                  onClick={() => close(person)}
                >
                  {busy === person.id ? '…' : `بستن همهٔ نشست‌ها (${closable.length.toLocaleString('fa-IR')})`}
                </button>
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}
