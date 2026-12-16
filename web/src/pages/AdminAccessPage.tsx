import { useCallback, useEffect, useState } from 'react'
import { adminFetchAccess, adminSetClub, adminUpdateAccess, type AccessSettings } from '../api'
import { formatDate } from '../utils'
import { useShowMore } from '../usePaging'

/** Customer features, club subscriptions and the café's network allow-list. */
export default function AdminAccessPage() {
  const [access, setAccess] = useState<AccessSettings | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newIp, setNewIp] = useState('')

  /** Runs a change and shows the settings the server answers with, or the reason it refused. */
  const run = useCallback(async (work: () => Promise<AccessSettings>) => {
    setBusy(true)
    setError('')
    try {
      setAccess(await work())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    run(adminFetchAccess)
  }, [run])

  // Every member is read (the count comes from them), and shown a page at a time.
  const { shown: shownMembers, hasMore: moreMembers, endRef: endMembers } = useShowMore(access?.members ?? [])

  if (!access) return <p className="empty">{error || 'در حال بارگذاری…'}</p>

  const on = access.flags.clubSubscription
  const skillsOn = access.flags.skillsProjects
  const themeOn = access.flags.christmasTheme
  const addIp = (ip: string) => run(() => adminUpdateAccess({ ipWhitelist: [...access.ipWhitelist, ip.trim()] }))

  return (
    <div className="access-page">
      {error && <p className="error-text" role="alert">{error}</p>}
      <section className="access-card">
        <header>
          <div>
            <h2>تم کریسمس</h2>
            <p>
              برف و تزئینات کریسمس را در منو و صفحه‌های کاربران روشن یا خاموش کنید.
              تغییر به‌صورت خودکار ذخیره می‌شود و تا ۳۰ ثانیه بعد روی صفحه‌های باز هم اعمال می‌شود.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="تم کریسمس"
            aria-checked={themeOn}
            className={themeOn ? 'flag-switch on' : 'flag-switch'}
            disabled={busy}
            onClick={() => run(() => adminUpdateAccess({ christmasTheme: !themeOn }))}
          >
            {themeOn ? 'فعال' : 'غیرفعال'}
          </button>
        </header>
      </section>

      <section className="access-card">
        <header>
          <div>
            <h2>مهارت‌ها و پروژه‌ها</h2>
            <p>
              وقتی خاموش باشد، تب «مهارت» در نوار پایین و بخش مهارت‌ها در پروفایل اعضا دیده نمی‌شود و کسی مهارت،
              پیشنهاد همکاری یا پروژهٔ تازه نمی‌سازد. آنچه قبلاً ثبت شده پاک نمی‌شود و با روشن کردن برمی‌گردد.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={skillsOn}
            className={`flag-switch${skillsOn ? ' on' : ''}`}
            disabled={busy}
            onClick={() => run(() => adminUpdateAccess({ skillsProjects: !skillsOn }))}
          >
            {skillsOn ? 'فعال' : 'غیرفعال'}
          </button>
        </header>
      </section>

      <section className="access-card">
        <header>
          <div>
            <h2>اشتراک پلن بی کلاب</h2>
            <p>
              وقتی روشن باشد، فقط کسی وارد پروفایل خودش می‌شود که اشتراک دارد یا با اینترنت کافه وصل است. بقیه پیام
              «اشتراک تهیه کن یا با نت کافه وارد شو» را می‌بینند.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            className={`flag-switch${on ? ' on' : ''}`}
            disabled={busy}
            onClick={() => run(() => adminUpdateAccess({ clubSubscription: !on }))}
          >
            {on ? 'فعال' : 'غیرفعال'}
          </button>
        </header>
      </section>

      <section className="access-card">
        <h2>نشانی‌های مجاز (اینترنت کافه)</h2>
        <p>
          هر کس از این نشانی‌ها وصل شود بدون اشتراک وارد پروفایلش می‌شود. یک IP، یا یک محدوده مثل{' '}
          <code dir="ltr">192.168.1.0/24</code>.
        </p>
        <ul className="ip-list">
          {access.ipWhitelist.length === 0 && <li className="empty">هنوز نشانی‌ای اضافه نشده است.</li>}
          {access.ipWhitelist.map((ip) => (
            <li key={ip}>
              <code dir="ltr">{ip}</code>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => run(() => adminUpdateAccess({ ipWhitelist: access.ipWhitelist.filter((x) => x !== ip) }))}
              >
                حذف
              </button>
            </li>
          ))}
        </ul>
        <form
          className="ip-add"
          onSubmit={(e) => {
            e.preventDefault()
            addIp(newIp).then(() => setNewIp(''))
          }}
        >
          <input
            className="skill-input"
            placeholder="مثلاً 5.200.10.20"
            value={newIp}
            onChange={(e) => setNewIp(e.target.value)}
            dir="ltr"
            aria-label="نشانی IP"
            required
          />
          <button className="btn btn-navy" type="submit" disabled={busy}>
            افزودن
          </button>
        </form>
        {!access.ipWhitelist.includes(access.yourIp) && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => addIp(access.yourIp)}>
            افزودن نشانی همین دستگاه (<span dir="ltr">{access.yourIp}</span>)
          </button>
        )}
      </section>

      <section className="access-card">
        <h2>اعضا و اشتراک</h2>
        <div className="member-list">
          {shownMembers.map((m) => (
            <article key={m.id} className={`member-row${m.active ? ' active' : ''}`}>
              <div>
                <strong>{m.name}</strong>
                <span dir="ltr">{m.contact}</span>
                <span>
                  {m.always
                    ? 'همیشه مشترک'
                    : m.active && m.clubUntil
                      ? `مشترک تا ${formatDate(m.clubUntil)}`
                      : 'بدون اشتراک'}
                </span>
              </div>
              {!m.always && (
                <div className="proposal-actions">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => adminSetClub(m.id, true))}>
                    {m.active ? 'یک ماه دیگر' : 'اشتراک یک‌ماهه'}
                  </button>
                  {m.active && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => adminSetClub(m.id, false))}>
                      لغو اشتراک
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
          {moreMembers && <div ref={endMembers} className="list-end" aria-hidden />}
          {access.members.length === 0 && <p className="empty">هنوز عضوی ثبت‌نام نکرده است.</p>}
        </div>
      </section>
    </div>
  )
}
