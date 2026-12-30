import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  adminAddExpense,
  adminDeleteExpense,
  adminRecordPurchase,
  adminSetExpensePhoto,
  expensePhotoUrl,
  fetchExpenses,
  fetchProfit,
  type CostIngredient,
  type Expense,
  type ItemProfit,
  type ProfitMonth,
  type ProfitView,
} from '../api'
import { PRICED_PER, PRICED_UNIT, averageCost, formatUnitCost } from '../costs'
import { latinInput } from '../latinKeys'
import { formatDate, formatPrice, formatTime, PAYMENT_LABEL } from '../utils'
import { formatAmount } from './AdminInventoryPage'
import { useAdminAccess } from '../components/AdminAccess'

/** A receipt's photo is made a JPEG no wider or taller than this before it is sent (a phone's photo is far bigger). */
const PHOTO_EDGE = 1600
const PHOTO_QUALITY = 0.85

/** A photo picked on the phone, made smaller and a JPEG: enough to read a receipt, quick to send. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('عکس آماده نشد'))), 'image/jpeg', PHOTO_QUALITY),
  )
}

type Tab = 'expenses' | 'purchase' | 'items' | 'months'

/**
 * Staff: the café's expenses (product owner, 2026-11-25). Recording one: what it was for, how much (toman), and a
 * photo of its receipt if there is one (the phone's camera or its gallery). Below, every expense, newest first,
 * with who recorded it and when; its photo opens large; one recorded by mistake can be removed. At the top, this
 * month's total and the total of all.
 *
 * And what the café earns (product owner, 2026-11-29), worked out by itself from the store:
 *  - خرید مواد اولیه: ingredients bought, how much and for how much; the stock goes up, the ingredient's cost moves
 *    to the weighted average of what was left and what came, and the purchase is an expense with no more typing;
 *  - سود هر آیتم: each menu item's price, what its recipe costs, and what is left;
 *  - سود ماهانه: sales less the cost of what was sold less the other expenses, month by month, as a chart.
 */
export default function AdminExpensesPage() {
  const { can, staff } = useAdminAccess()
  const canWrite = can('expenses')
  const monthly = !staff?.access?.days && can('history.view') && can('profit.view') && can('revenue.view')
  const [tab, setTab] = useState<Tab>('expenses')
  const [profit, setProfit] = useState<ProfitView | null>(null)
  const [expenses, setExpenses] = useState<Expense[] | null>(null)
  const [error, setError] = useState('')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState('')
  const [viewing, setViewing] = useState<{ id: string; url: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function load() {
    const [answer, earned] = await Promise.all([fetchExpenses(), fetchProfit()])
    setExpenses(answer.expenses)
    setProfit(earned)
  }

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : 'خطا'))
  }, [])

  /** The photo picked (or none), shown small in the form; the address of the one before let go. */
  function pick(file: File | null) {
    if (preview) URL.revokeObjectURL(preview)
    setPhoto(file)
    setPreview(file ? URL.createObjectURL(file) : '')
    if (!file && fileRef.current) fileRef.current.value = ''
  }

  const allExpenses = useMemo(() => (expenses ?? []).reduce((sum, e) => sum + e.amount, 0), [expenses])
  const amountValue = Number(amount.replace(/[^0-9]/g, ''))
  const currentMonth = profit?.months.at(-1)
  const thisMonthProfit = currentMonth?.profit ?? null

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!description.trim()) return setError('توضیح هزینه را بنویس')
    if (!amountValue) return setError('مبلغ را وارد کن')
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { expense } = await adminAddExpense(description.trim(), amountValue)
      if (photo) {
        try {
          await adminSetExpensePhoto(expense.id, await shrink(photo))
        } catch (err) {
          // The expense is kept; only its photo did not go.
          setError(`هزینه ثبت شد ولی عکس نرفت: ${err instanceof Error ? err.message : 'خطا'}`)
        }
      }
      setDescription('')
      setAmount('')
      pick(null)
      setNotice('هزینه ثبت شد')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت هزینه ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  async function remove(id: string) {
    if (confirming !== id) {
      setConfirming(id)
      return
    }
    setConfirming('')
    setError('')
    try {
      await adminDeleteExpense(id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حذف ناموفق بود')
    }
  }

  async function open(id: string) {
    try {
      setViewing({ id, url: await expensePhotoUrl(id) })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'عکس خوانده نشد')
    }
  }

  function close() {
    if (viewing) URL.revokeObjectURL(viewing.url)
    setViewing(null)
  }

  return (
    <div className="campaigns-page expenses-page">
      <div className="inventory-summary expenses-summary">
        {monthly && <div>
          <strong>{currentMonth ? formatPrice(currentMonth.expenses + currentMonth.purchases) : '…'}</strong>
          <span>هزینه‌های این ماه</span>
        </div>}
        <div>
          <strong>{formatPrice(allExpenses)}</strong>
          <span>{staff?.access?.days ? 'هزینه‌های بازه مجاز' : 'جمع همهٔ هزینه‌ها'}</span>
        </div>
        <div>
          <strong>{(expenses?.length ?? 0).toLocaleString('fa-IR')}</strong>
          <span>تعداد هزینه‌ها</span>
        </div>
        {monthly && <div className={thisMonthProfit !== null && thisMonthProfit < 0 ? 'warn' : ''}>
          <strong>{thisMonthProfit === null ? '…' : <Money value={thisMonthProfit} />}</strong>
          <span>سود برآوردی این ماه</span>
        </div>}
      </div>

      <div className="cats admin-menu-cats" role="tablist">
        {(
          [
            ['expenses', 'هزینه‌ها'],
            ['purchase', 'خرید مواد اولیه'],
            ['items', 'سود هر آیتم'],
            ['months', 'سود ماهانه'],
          ] as [Tab, string][]
        ).filter(([key]) => (key !== 'purchase' || canWrite) && (key !== 'months' || monthly) && (key !== 'items' || can('profit.view'))).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={`cat-btn${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {(tab !== 'expenses' || !canWrite) && error && <p className="error-text">{error}</p>}
      {tab !== 'expenses' && !profit && !error && <p className="empty">در حال محاسبه…</p>}
      {tab === 'purchase' && profit && <PurchaseTab ingredients={profit.ingredients} onDone={load} />}
      {tab === 'items' && profit && <ItemsTab items={profit.items} />}
      {tab === 'months' && profit && <MonthsTab months={profit.months} />}

      {tab === 'expenses' && (
      <>
      {canWrite && <form className="campaign-form expense-form" onSubmit={submit}>
        <h2>ثبت هزینه</h2>
        <label>
          <span>توضیحات</span>
          <textarea
            className="skill-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="مثلاً خرید شیر و قهوه"
            required
          />
        </label>
        <label>
          <span>مبلغ (تومان)</span>
          <input
            className="skill-input"
            inputMode="numeric"
            dir="ltr"
            value={amount}
            onChange={latinInput((v) => setAmount(v.replace(/[^0-9]/g, '')))}
            placeholder="0"
            required
          />
          {amountValue > 0 && <small className="expense-amount-words">{formatPrice(amountValue)}</small>}
        </label>
        <div className="expense-photo-field">
          <span>عکس (اختیاری)</span>
          {/* The phone's own picker (camera or gallery), behind a button in the panel's words. */}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="expense-file"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
          {!preview && (
            <button type="button" className="btn btn-ghost btn-sm expense-pick" onClick={() => fileRef.current?.click()}>
              📷 انتخاب یا گرفتن عکس
            </button>
          )}
          {preview && (
            <div className="expense-preview">
              <img src={preview} alt="پیش‌نمایش عکس هزینه" />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => pick(null)}
              >
                برداشتن عکس
              </button>
            </div>
          )}
        </div>
        {error && <p className="error-text">{error}</p>}
        {notice && <p className="expense-notice">{notice}</p>}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'در حال ثبت…' : 'ثبت هزینه'}
        </button>
      </form>}

      {expenses === null ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : expenses.length === 0 ? (
        <p className="empty">هنوز هزینه‌ای ثبت نشده</p>
      ) : (
        <ul className="expense-list">
          {expenses.map((e) => (
            <li key={e.id} className="expense-row">
              <div className="expense-main">
                <strong>{e.description}</strong>
                <span className="expense-meta">
                  {e.kind === 'stock' && <span className="inventory-badge ok expense-auto">خودکار · انبار</span>}
                  {formatDate(e.createdAt)} · {formatTime(e.createdAt)}
                  {e.by ? ` · ${e.by}` : ''}
                </span>
              </div>
              <strong className="expense-amount">{formatPrice(e.amount)}</strong>
              <div className="expense-actions">
                {e.photo && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(e.id)}>
                    عکس
                  </button>
                )}
                {canWrite && <button type="button" className={`btn btn-sm ${confirming === e.id ? 'btn-danger' : 'btn-ghost'}`} onClick={() => remove(e.id)}>
                  {confirming === e.id ? 'مطمئنی؟ حذف' : 'حذف'}
                </button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      </>
      )}

      {viewing && (
        <div className="expense-viewer" role="dialog" aria-label="عکس هزینه" onClick={close}>
          <img src={viewing.url} alt="عکس هزینه" />
          <button type="button" className="btn btn-primary" onClick={close}>
            بستن
          </button>
        </div>
      )}
    </div>
  )
}

/** An amount of money that may be below zero: the minus kept beside the number, whichever way the line runs. */
function Money({ value }: { value: number }) {
  return (
    <>
      <bdi dir="ltr">
        {value < 0 ? '−' : ''}
        {Math.abs(value).toLocaleString('fa-IR')}
      </bdi>{' '}
      تومان
    </>
  )
}

// —— خرید مواد اولیه ——

/**
 * Ingredients bought: which, how much, and what was paid in all. Before it is sent, the form shows the price this
 * purchase comes to and the average the ingredient's cost will move to (what is left at the old cost, what comes at
 * the new). Below, every ingredient with its cost; those with none yet are marked, as items made of them show too
 * little cost.
 */
function PurchaseTab({ ingredients, onDone }: { ingredients: CostIngredient[]; onDone: () => Promise<void> }) {
  const [ingredientId, setIngredientId] = useState('')
  const [amount, setAmount] = useState('')
  const [paid, setPaid] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const sorted = useMemo(() => [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'fa')), [ingredients])
  const ingredient = ingredients.find((i) => i.id === ingredientId) ?? null
  // The amount is asked in kilos and litres (and pieces), as it is bought; the store counts grams and millilitres.
  const per = ingredient ? PRICED_PER[ingredient.unit] : 1
  const amountValue = Number(amount) * per
  const paidValue = Number(paid)
  const ready = !!ingredient && amountValue > 0 && paidValue > 0
  const unpriced = ingredients.filter((i) => i.unitCost === null).length

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ingredient) return setError('ماده را انتخاب کن')
    if (!(amountValue > 0)) return setError('مقدار خرید را بنویس')
    if (!(paidValue > 0)) return setError('مبلغ خرید را بنویس')
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const answer = await adminRecordPurchase(ingredient.id, amountValue, paidValue, note.trim())
      setNotice(
        `خرید ثبت شد: موجودی ${ingredient.name} ${formatAmount(answer.ingredient.stock, ingredient.unit)}` +
          (answer.ingredient.unitCost !== null ? `، قیمت میانگین ${formatUnitCost(answer.ingredient.unitCost, ingredient.unit)}` : ''),
      )
      setAmount('')
      setPaid('')
      setNote('')
      await onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت خرید ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <form className="campaign-form expense-form" onSubmit={submit}>
        <h2>ثبت خرید مواد اولیه</h2>
        <p className="inventory-meta">موجودی انبار زیاد می‌شود، قیمت ماده میانگین‌گیری می‌شود و خرید خودش به هزینه‌ها می‌رود.</p>
        <label>
          <span>ماده</span>
          <select className="skill-input" value={ingredientId} onChange={(e) => setIngredientId(e.target.value)} required>
            <option value="">انتخاب ماده…</option>
            {sorted.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>مقدار خرید ({ingredient ? PRICED_UNIT[ingredient.unit] : 'کیلوگرم / لیتر / عدد'})</span>
          <input className="skill-input" type="number" inputMode="decimal" min={0} step="any" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label>
          <span>مبلغ پرداختی، کل (تومان)</span>
          <input className="skill-input" inputMode="numeric" dir="ltr" value={paid} onChange={latinInput((v) => setPaid(v.replace(/[^0-9]/g, '')))} placeholder="0" required />
          {paidValue > 0 && <small className="expense-amount-words">{formatPrice(paidValue)}</small>}
        </label>
        <label>
          <span>یادداشت (اختیاری)</span>
          <input className="skill-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="مثلاً نام فروشنده" />
        </label>
        {ingredient && ready && (
          <dl className="purchase-preview">
            <div>
              <dt>مانده در انبار</dt>
              <dd>
                {formatAmount(Math.max(0, ingredient.stock), ingredient.unit)}
                {ingredient.unitCost !== null ? ` · ${formatUnitCost(ingredient.unitCost, ingredient.unit)}` : ' · قیمت ثبت نشده'}
              </dd>
            </div>
            <div>
              <dt>این خرید</dt>
              <dd>
                {formatAmount(amountValue, ingredient.unit)} · {formatUnitCost(paidValue / amountValue, ingredient.unit)}
              </dd>
            </div>
            <div className="result">
              <dt>قیمت میانگین جدید</dt>
              <dd>{formatUnitCost(averageCost(ingredient.stock, ingredient.unitCost, amountValue, paidValue), ingredient.unit)}</dd>
            </div>
          </dl>
        )}
        {error && <p className="error-text">{error}</p>}
        {notice && <p className="expense-notice">{notice}</p>}
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'در حال ثبت…' : 'ثبت خرید'}
        </button>
      </form>

      <h3 className="profit-heading">قیمت مواد اولیه</h3>
      {unpriced > 0 && (
        <p className="inventory-sample-note">
          قیمت {unpriced.toLocaleString('fa-IR')} ماده هنوز ثبت نشده؛ تا وقتی خریدی با مبلغ برایشان ثبت نشود (یا قیمتشان در انبار › ویرایش نوشته نشود)، در
          هزینهٔ آیتم‌ها صفر حساب می‌شوند.
        </p>
      )}
      <ul className="profit-list">
        {[...sorted].sort((a, b) => Number(a.unitCost !== null) - Number(b.unitCost !== null)).map((i) => (
          <li key={i.id} className={i.unitCost === null ? 'unknown' : ''}>
            <div className="profit-name">
              <strong>{i.name}</strong>
              <span>موجودی {formatAmount(i.stock, i.unit)}</span>
            </div>
            <span className="profit-figure">{i.unitCost === null ? 'قیمت ثبت نشده' : formatUnitCost(i.unitCost, i.unit)}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

// —— سود هر آیتم ——

/**
 * Each menu item's serving: its price, what its recipe costs at today's ingredient costs, and what is left, with the
 * margin. The most profit first, or the least. An item with no recipe has no cost to show; one whose recipe has
 * ingredients with no cost yet says which, since its cost is then too low.
 */
function ItemsTab({ items }: { items: ItemProfit[] }) {
  const [order, setOrder] = useState<'most' | 'least'>('most')
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const wanted = items.filter((i) => !query.trim() || i.name.includes(query.trim()))
    const byProfit = (a: ItemProfit, b: ItemProfit) => ((a.profit ?? 0) - (b.profit ?? 0)) * (order === 'most' ? -1 : 1)
    // Those whose whole cost is known are the ones to compare; an item with an ingredient of no known cost shows
    // more profit than it makes, so it comes after them, marked; last, those with no recipe at all.
    const known = wanted.filter((i) => i.profit !== null && !i.missing.length).sort(byProfit)
    const partly = wanted.filter((i) => i.profit !== null && i.missing.length > 0).sort(byProfit)
    return [...known, ...partly, ...wanted.filter((i) => i.profit === null)]
  }, [items, order, query])

  return (
    <>
      <div className="inventory-tools">
        <input className="skill-input" placeholder="جستجوی آیتم…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className={`cat-btn${order === 'most' ? ' active' : ''}`} onClick={() => setOrder('most')}>
          بیشترین سود
        </button>
        <button type="button" className={`cat-btn${order === 'least' ? ' active' : ''}`} onClick={() => setOrder('least')}>
          کمترین سود
        </button>
      </div>
      <p className="inventory-meta profit-explain">سود هر سرو = قیمت فروش − هزینهٔ مواد اولیهٔ دستور تهیه (با قیمت میانگین امروز انبار).</p>
      {shown.length === 0 && <p className="empty">آیتمی پیدا نشد.</p>}
      <ul className="profit-list">
        {shown.map((item) => (
          <li key={item.id} className={item.profit === null || item.missing.length ? 'unknown' : item.profit < 0 ? 'loss' : ''}>
            <div className="profit-name">
              <strong>{item.name}</strong>
              {item.cost === null ? (
                <span>دستور تهیه ندارد؛ هزینه‌ای حساب نشد</span>
              ) : (
                <span>
                  فروش {formatPrice(item.price)} · مواد اولیه {formatPrice(item.cost)}
                </span>
              )}
              {item.missing.length > 0 && <span className="profit-missing">قیمت ثبت نشده (صفر حساب شد): {item.missing.join('، ')}</span>}
            </div>
            {item.profit !== null && (
              <div className="profit-figure">
                <strong>
                  <Money value={item.profit} />
                </strong>
                {item.missing.length > 0 ? (
                  <span className="inventory-badge muted">هزینه ناقص</span>
                ) : item.margin !== null && (
                  <span className={`inventory-badge${item.margin >= 50 ? ' ok' : item.margin < 0 ? ' out' : ''}`}>
                    <bdi dir="ltr">
                      {item.margin < 0 ? '−' : ''}
                      {Math.abs(item.margin).toLocaleString('fa-IR')}٪
                    </bdi>{' '}
                    حاشیه
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

// —— سود ماهانه ——

const MONTH_PAYMENT_LABEL = { ...PAYMENT_LABEL, unrecorded: 'ثبت‌نشده' }
const faCount = (n: number) => n.toLocaleString('fa-IR')

function MonthlyBreakdown({ month, months, onSelect }: {
  month: ProfitMonth
  months: ProfitMonth[]
  onSelect: (key: string) => void
}) {
  const { estimated, incomplete, unverified } = month.costQuality
  const methods = Object.keys(MONTH_PAYMENT_LABEL) as (keyof typeof MONTH_PAYMENT_LABEL)[]
  return (
    <section className="chart-block profit-breakdown" aria-labelledby="profit-breakdown-title">
      <div className="profit-breakdown-header">
        <h3 id="profit-breakdown-title">جزئیات ماه</h3>
        <label>
          <span>ماه گزارش</span>
          <select value={month.key} onChange={(event) => onSelect(event.target.value)}>
            {[...months].reverse().map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </label>
      </div>
      <div className="inventory-summary profit-breakdown-orders">
        <div>
          <strong><Money value={month.sales} /></strong>
          <span>جمع سفارش‌ها · {faCount(month.orders)}</span>
        </div>
        <div>
          <strong><Money value={month.deliveredSales} /></strong>
          <span>تحویل‌شده · {faCount(month.deliveredOrders)}</span>
        </div>
        <div>
          <strong><Money value={month.sales - month.deliveredSales} /></strong>
          <span>باز · {faCount(month.orders - month.deliveredOrders)}</span>
        </div>
      </div>
      <h4>روش پرداخت ثبت‌شده</h4>
      <div className="profit-table-wrap">
        <table className="profit-table" aria-label="مبالغ سفارش‌ها به تفکیک روش پرداخت">
          <thead>
            <tr><th scope="col">روش پرداخت</th><th scope="col">تعداد سفارش</th><th scope="col">مبلغ (تومان)</th></tr>
          </thead>
          <tbody>
            {methods.map((method) => (
              <tr key={method}>
                <th scope="row">{MONTH_PAYMENT_LABEL[method]}</th>
                <td>{faCount(month.payments[method].orders)}</td>
                <td>{faCount(month.payments[method].total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="inventory-meta profit-explain">
        مبالغ بر اساس تاریخ ثبت سفارش و روش پرداخت فعلی‌اند. کارت‌خوان برای سفارش‌های قدیمی بدون روش پرداخت به‌صورت پیش‌فرض ثبت شده است. برای تأیید دریافت وجه، رسید را بررسی کنید.
      </p>
      {(estimated > 0 || incomplete > 0 || unverified > 0) && (
        <div className="profit-cost-quality">
          <strong>وضعیت هزینهٔ مواد اولیه</strong>
          <ul>
            {estimated > 0 && <li>{faCount(estimated)} سفارش با قیمت فعلی مواد برآورد شده است.</li>}
            {incomplete > 0 && <li>{faCount(incomplete)} سفارش دستور تهیه یا قیمت کامل ندارد. سود این ماه ممکن است بیشتر از مقدار واقعی باشد.</li>}
            {unverified > 0 && <li>کامل بودن هزینهٔ ذخیره‌شده برای {faCount(unverified)} سفارش قدیمی مشخص نیست.</li>}
          </ul>
        </div>
      )}
    </section>
  )
}

const PROFIT_COLOUR = '#15803d'
const LOSS_COLOUR = '#d64545'
/** Money on the chart's axis: millions of toman, or thousands while the figures are small. */
const axisMoney = (value: number, inMillions: boolean) => (value / (inMillions ? 1_000_000 : 1000)).toLocaleString('fa-IR', { maximumFractionDigits: 1 })

/**
 * The profit of each of the last twelve months (Iran's calendar) as bars, green above zero and red below, and under
 * the chart the same months in figures, newest first: sales, the cost of the ingredients sold, the other expenses
 * and what is left; what was paid for ingredients that month beside them.
 */
function MonthsTab({ months }: { months: ProfitMonth[] }) {
  const [selectedMonth, selectMonth] = useState('')
  const month = months.find((m) => m.key === selectedMonth) ?? months.at(-1)
  const inMillions = months.some((m) => Math.abs(m.profit) >= 10_000_000)
  const active = months.filter((m) => m.orders || m.expenses || m.purchases)
  return (
    <>
      {month && <MonthlyBreakdown month={month} months={months} onSelect={selectMonth} />}
      <div className="chart-block">
        <h3>سود برآوردی ماهانه ({inMillions ? 'میلیون' : 'هزار'} تومان)</h3>
        <div style={{ width: '100%', height: 280 }} dir="ltr">
          <ResponsiveContainer>
            <BarChart data={months} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(var(--ink-rgb), 0.12)" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: 'var(--navy)', fontSize: 10 }} interval={0} angle={-40} textAnchor="end" height={54} />
              <YAxis tick={{ fill: 'var(--navy)', fontSize: 11 }} width={48} tickFormatter={(v: number) => axisMoney(v, inMillions)} />
              <ReferenceLine y={0} stroke="rgba(var(--ink-rgb), 0.45)" />
              <Tooltip
                cursor={{ fill: 'rgba(var(--ink-rgb), 0.06)' }}
                content={({ active: on, payload }) => {
                  const m = on ? (payload?.[0]?.payload as ProfitMonth | undefined) : undefined
                  if (!m) return null
                  return (
                    <div className="profit-tip" dir="rtl">
                      <strong>{m.label}</strong>
                      <span>فروش: {formatPrice(m.sales)}</span>
                      <span>مواد اولیهٔ فروش‌رفته: {formatPrice(m.cost)}</span>
                      <span>هزینه‌های دیگر: {formatPrice(m.expenses)}</span>
                      <b className={m.profit < 0 ? 'loss' : ''}>
                        سود: <Money value={m.profit} />
                      </b>
                    </div>
                  )
                }}
              />
              <Bar dataKey="profit" radius={[5, 5, 0, 0]} maxBarSize={34}>
                {months.map((m) => (
                  <Cell key={m.key} fill={m.profit < 0 ? LOSS_COLOUR : PROFIT_COLOUR} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="inventory-meta profit-explain">
        سود برآوردی هر ماه = مبلغ سفارش‌های لغونشده بر اساس ماه ثبت سفارش − هزینهٔ مواد اولیهٔ همان فروش − هزینه‌های دیگر. خرید مواد اولیه دوباره کم نمی‌شود، چون هزینه‌اش وقتی
        حساب می‌شود که فروخته شود. حقوق پرسنل فقط اگر به‌عنوان هزینه ثبت شده باشد حساب می‌شود.
      </p>
      {active.length === 0 ? (
        <p className="empty">هنوز فروش یا هزینه‌ای در این دوازده ماه ثبت نشده.</p>
      ) : (
        <div className="profit-table-wrap">
          <table className="profit-table">
            <thead>
              <tr>
                <th>ماه</th>
                <th>فروش</th>
                <th>مواد اولیه</th>
                <th>هزینه‌های دیگر</th>
                <th>سود</th>
                <th>خرید مواد</th>
              </tr>
            </thead>
            <tbody>
              {[...active].reverse().map((m) => (
                <tr key={m.key}>
                  <th>{m.label}</th>
                  <td>{m.sales.toLocaleString('fa-IR')}</td>
                  <td>{m.cost.toLocaleString('fa-IR')}</td>
                  <td>{m.expenses.toLocaleString('fa-IR')}</td>
                  <td className={m.profit < 0 ? 'loss' : 'gain'}>
                    <bdi dir="ltr">
                      {m.profit < 0 ? '−' : ''}
                      {Math.abs(m.profit).toLocaleString('fa-IR')}
                    </bdi>
                  </td>
                  <td>{m.purchases.toLocaleString('fa-IR')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
