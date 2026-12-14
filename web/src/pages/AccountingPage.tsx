import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { fetchAccounting, resetSalesStats, updateStaffSalary } from '../api'
import type { Accounting } from '../types'
import { formatPrice } from '../utils'
import { useShowMore } from '../usePaging'

export default function AccountingPage() {
  const [data, setData] = useState<Accounting | null>(null)
  const [error, setError] = useState('')
  const [salaryDrafts, setSalaryDrafts] = useState<Record<string, string>>({})
  const [savingId, setSavingId] = useState('')
  const [askingReset, setAskingReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [notice, setNotice] = useState('')

  async function load() {
    const next = await fetchAccounting(14)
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

  // Every customer is in the totals; the list shows them a page at a time.
  const { shown: shownCustomers, hasMore: moreCustomers, endRef: endCustomers } = useShowMore(data?.customers ?? [])

  if (error && !data) return <p className="error-text">{error}</p>
  if (!data) return <p className="empty">در حال محاسبه…</p>

  const chartData = data.series.map((d) => ({
    ...d,
    label: d.date.slice(5),
    revenueT: Math.round(d.revenue / 1000),
  }))

  return (
    <div>
      {error && <p className="error-text">{error}</p>}
      {notice && (
        <p className="muted-line" role="status">
          {notice}
        </p>
      )}

      <div className="stats-row">
        <div className="stat accent">
          <p className="label">دخل امروز</p>
          <p className="value">{formatPrice(data.today.revenue)}</p>
        </div>
        <div className="stat">
          <p className="label">سفارش امروز</p>
          <p className="value">{data.today.orders}</p>
        </div>
        <div className="stat">
          <p className="label">تعداد مشتریان</p>
          <p className="value">{data.customerCount}</p>
        </div>
        {/* The payroll only for roles that see salaries (owner, accountant); the server sends none otherwise. */}
        {data.showSalaries !== false && (
          <div className="stat">
            <p className="label">جمع حقوق ماهانه</p>
            <p className="value">{formatPrice(data.totalSalaries)}</p>
          </div>
        )}
      </div>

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

      <div className="chart-block">
        <h3>مشتریان و تعداد سفارش</h3>
        {(data.customers || []).length === 0 ? (
          <p className="empty">هنوز مشتری ثبت نشده.</p>
        ) : (
          <div className="order-list">
            {shownCustomers.map((c) => (
              <div key={c.id} className="sheet-line" style={{ borderBottom: '1px solid rgba(var(--ink-rgb), 0.1)' }}>
                <span>
                  <strong>{c.name}</strong>
                  {c.contact ? ` · ${c.contact}` : ''}
                  <div className="muted-line">{c.orderCount} سفارش</div>
                </span>
                <strong>{formatPrice(c.totalSpent)}</strong>
              </div>
            ))}
            {moreCustomers && <div ref={endCustomers} className="list-end" aria-hidden />}
          </div>
        )}
      </div>

      <div className="chart-block">
        <h3>درآمد روزانه (هزار تومان)</h3>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(var(--ink-rgb), 0.12)" />
              <XAxis dataKey="label" tick={{ fill: 'var(--navy)', fontSize: 11 }} />
              <YAxis tick={{ fill: 'var(--navy)', fontSize: 11 }} width={40} />
              <Tooltip
                contentStyle={{
                  background: 'var(--cream)',
                  border: '1px solid var(--navy)',
                  borderRadius: 12,
                  direction: 'rtl',
                }}
                formatter={(value) => [`${value} هزار`, 'درآمد']}
              />
              <Bar dataKey="revenueT" fill="#E85A2A" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="chart-block">
        <h3>تعداد سفارش روزانه</h3>
        <div style={{ width: '100%', height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(var(--ink-rgb), 0.12)" />
              <XAxis dataKey="label" tick={{ fill: 'var(--navy)', fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--navy)', fontSize: 11 }} width={30} />
              <Tooltip
                contentStyle={{
                  background: 'var(--cream)',
                  border: '1px solid var(--navy)',
                  borderRadius: 12,
                  direction: 'rtl',
                }}
              />
              <Bar dataKey="orders" fill="var(--navy)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <h3 style={{ marginTop: '1.5rem' }}>پرفروش‌های امروز</h3>
      {data.topItems.length === 0 ? (
        <p className="empty">هنوز فروشی ثبت نشده.</p>
      ) : (
        <div className="order-list">
          {data.topItems.map((item) => (
            <div key={item.name} className="sheet-line" style={{ borderBottom: '1px solid rgba(var(--ink-rgb), 0.1)' }}>
              <span>
                {item.name} · {item.qty} عدد
              </span>
              <strong>{formatPrice(item.revenue)}</strong>
            </div>
          ))}
        </div>
      )}

      {/* Only the owner gets canResetStats; the server checks the role again (stats.reset). */}
      {data.canResetStats && (
        <div className="stats-reset">
          <h3>صفر کردن آمار</h3>
          <p>
            همهٔ سفارش‌ها پاک می‌شوند و دخل، نمودارها، پرفروش‌ها و تعداد مشتریان از صفر شروع می‌شوند. کاربران، چت‌ها،
            منو و انبار دست نمی‌خورند.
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
