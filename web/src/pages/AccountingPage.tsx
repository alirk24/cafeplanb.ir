import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { useAdminAccess } from '../components/AdminAccess'
import DailyCharts from './DailyCharts'
import { fetchAccounting, resetSalesStats, updateStaffSalary } from '../api'
import type { Accounting } from '../types'
import { formatPrice } from '../utils'

const tehran = { timeZone: 'Asia/Tehran' }
const persianDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { ...tehran, dateStyle: 'full' })

export default function AccountingPage() {
  const owner = useAdminAccess().staff?.role === 'owner'
  const [params, setParams] = useSearchParams()
  const today = new Date().toLocaleDateString('en-CA', tehran)
  const value = owner ? params.get('date') || '' : ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '0001-01-01' && value <= today &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value) ? value : ''
  function select(day: string) {
    const next = new URLSearchParams(params)
    if (day) next.set('date', day)
    else next.delete('date')
    setParams(next, { replace: true })
  }
  function step(offset: number) {
    select(new Date(Date.parse(date || today) + offset * 86400000).toISOString().slice(0, 10))
  }
  return <>
    {owner && <section className="accounting-date" aria-label="انتخاب تاریخ گزارش">
      <label>گزارش ساعتی · تاریخ میلادی
        <input className="skill-input" type="date" dir="ltr" min="0001-01-01" max={today} value={date}
          onChange={e => select(e.target.value)} />
      </label>
      <div>
        <button className="btn btn-sm btn-ghost" onClick={() => step(-1)} disabled={date === '0001-01-01'}>روز قبل</button>
        <button className="btn btn-sm btn-ghost" onClick={() => select(today)}>امروز</button>
        <button className="btn btn-sm btn-ghost" onClick={() => step(1)} disabled={!date || date >= today}>روز بعد</button>
        {date && <button className="btn btn-sm btn-primary" onClick={() => select('')}>بازگشت به تاریخچه</button>}
      </div>
      {date && <strong aria-live="polite">{persianDate.format(Date.parse(date))} · به وقت تهران</strong>}
    </section>}
    <AccountingReport key={date} date={date} />
  </>
}

function AccountingReport({ date }: { date: string }) {
  const dayLabel = date ? 'روز انتخابی' : 'امروز'
  const [data, setData] = useState<Accounting | null>(null)
  const [error, setError] = useState('')
  const [salaryDrafts, setSalaryDrafts] = useState<Record<string, string>>({})
  const [savingId, setSavingId] = useState('')
  const [askingReset, setAskingReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [notice, setNotice] = useState('')

  async function load() {
    const next = await fetchAccounting(date)
    setData(next)
    setSalaryDrafts(
      Object.fromEntries((next.salaries || []).map((s) => [s.id, String(s.salary || 0)])),
    )
  }

  useEffect(() => {
    load()
      .then(() => setError(''))
      .catch((e) => setError(e instanceof Error ? e.message : 'خطا'))
  }, [])

  async function saveSalary(id: string) {
    const raw = salaryDrafts[id]
    const salary = Number(raw)
    if (!Number.isFinite(salary) || salary < 0) {
      setError('مبلغ حقوق نامعتبر است')
      return
    }
    setSavingId(id)
    setError('')
    try {
      await updateStaffSalary(id, salary)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره حقوق ناموفق')
    } finally {
      setSavingId('')
    }
  }

  // The owner's reset: the server keeps a copy of the orders, then the page reads the (now empty) figures again.
  async function resetStats() {
    setResetting(true)
    setError('')
    setNotice('')
    try {
      const { removed } = await resetSalesStats()
      setAskingReset(false)
      await load()
      setNotice(removed ? `آمار صفر شد؛ ${removed} سفارش پاک شد.` : 'سفارشی برای پاک کردن نبود.')
    } catch (e) {
      setAskingReset(false)
      setError(e instanceof Error ? e.message : 'صفر کردن آمار ناموفق بود')
    } finally {
      setResetting(false)
    }
  }


  if (error && !data) return <p className="error-text">{error}</p>
  if (!data) return <p className="empty">در حال محاسبه…</p>


  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {notice && (
        <p className="muted-line" role="status">
          {notice}
        </p>
      )}

      <div className="stats-row">
        {data.today.revenue !== undefined && <div className="stat accent">
          <p className="label">دخل {dayLabel}</p>
          <p className="value">{formatPrice(data.today.revenue)}</p>
        </div>}
        {data.today.profit !== undefined && <div className="stat">
          <p className="label">{data.today.incomplete || data.today.estimated ? 'سود برآوردی' : 'سود'} {dayLabel}</p>
          <p className="value">{formatPrice(data.today.profit)}</p>
        </div>}
        {data.hourly && <>
          {data.today.cost !== undefined && <div className="stat"><p className="label">مواد مصرفی {dayLabel}</p><p className="value">{formatPrice(data.today.cost)}</p></div>}
          {data.today.expenses !== undefined && <div className="stat"><p className="label">سایر هزینه‌های {dayLabel}</p><p className="value">{formatPrice(data.today.expenses)}</p></div>}
          <div className="stat"><p className="label">سفارش‌های {dayLabel}</p><p className="value">{data.today.orders.toLocaleString('fa-IR')}</p></div>
        </>}
        {/* The payroll only for roles that see salaries (owner, accountant); the server sends none otherwise. */}
        {data.showSalaries !== false && (
          <div className="stat">
            <p className="label">جمع حقوق ماهانه</p>
            <p className="value">{formatPrice(data.totalSalaries)}</p>
          </div>
        )}
      </div>

      <DailyCharts series={data.series} hourly={data.hourly} />

      {data.showSalaries !== false && (
      <div className="chart-block">
        <h3>حقوق پرسنل</h3>
        <div className="order-list">
          {(data.salaries || []).map((s) => (
            <div key={s.id} className="salary-row">
              <div>
                <strong>{s.name}</strong>
                <div className="muted-line">
                  {s.roleLabel} · @{s.username}
                </div>
              </div>
              {data.canEditSalaries === false ? (
                <strong>{formatPrice(s.salary || 0)}</strong>
              ) : (
              <div className="salary-edit">
                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={salaryDrafts[s.id] ?? ''}
                  onChange={(e) =>
                    setSalaryDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                  }
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={savingId === s.id}
                  onClick={() => saveSalary(s.id)}
                >
                  {savingId === s.id ? '…' : 'ذخیره'}
                </button>
              </div>
              )}
            </div>
          ))}
        </div>
      </div>
      )}


      <h3 style={{ marginTop: '1.5rem' }}>پرفروش‌های {dayLabel}</h3>
      {data.topItems.length === 0 ? (
        <p className="empty">هنوز فروشی ثبت نشده.</p>
      ) : (
        <div className="order-list">
          {data.topItems.map((item) => (
            <div key={item.name} className="sheet-line" style={{ borderBottom: '1px solid rgba(var(--ink-rgb), 0.1)' }}>
              <span>
                {item.name} · {item.qty} عدد
              </span>
              {item.revenue !== undefined && <strong>{formatPrice(item.revenue)}</strong>}
            </div>
          ))}
        </div>
      )}

      {/* Only the owner gets canResetStats; the server checks the role again (stats.reset). */}
      {data.canResetStats && (
        <div className="stats-reset">
          <h3>صفر کردن آمار</h3>
          <p>
            همهٔ سفارش‌ها پاک می‌شوند. فروش و تعداد سفارش‌ها از صفر شروع می‌شوند و سود با هزینه‌های ثبت‌شده دوباره محاسبه می‌شود.
            کاربران، چت‌ها، منو و انبار دست نمی‌خورند.
          </p>
          <button
            type="button"
            className="btn btn-danger-ghost"
            disabled={!data.orderCount}
            onClick={() => setAskingReset(true)}
          >
            صفر کردن آمار
          </button>
        </div>
      )}

      {askingReset &&
        createPortal(
          <>
            <div className="sheet-backdrop" onClick={() => !resetting && setAskingReset(false)} />
            <div className="sheet confirm-sheet" role="dialog" aria-modal aria-label="صفر کردن آمار">
              <h2>آمار صفر شود؟</h2>
              <p>
                {data.orderCount} سفارش پاک می‌شود
                {data.openOrders ? `، از جمله ${data.openOrders} سفارش که هنوز تحویل نشده` : ''}. یک نسخه از آن‌ها روی
                سرور نگه داشته می‌شود، ولی از این صفحه برنمی‌گردند.
              </p>
              <button type="button" className="btn btn-danger" disabled={resetting} onClick={resetStats}>
                {resetting ? '…' : 'بله، صفر کن'}
              </button>
              <button type="button" className="btn btn-ghost" disabled={resetting} onClick={() => setAskingReset(false)}>
                انصراف
              </button>
            </div>
          </>,
          document.body,
        )}
    </div>
  )
}
