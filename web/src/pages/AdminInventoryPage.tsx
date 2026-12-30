import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  adminChangeStock,
  adminCreateIngredient,
  adminDeleteIngredient,
  adminSaveRecipe,
  adminUpdateIngredient,
  fetchInventory,
  type Ingredient,
  type InventoryUnit,
  type InventoryView,
  type RecipeLine,
  type StockMove,
} from '../api'
import { formatDate, formatPrice, formatTime } from '../utils'
import { PRICED_PER, PRICED_UNIT, averageCost, formatUnitCost } from '../costs'
import { latinInput } from '../latinKeys'
import { useAdminAccess } from '../components/AdminAccess'

/**
 * Staff: the café's store (product owner, 2026-11-22). Three tabs:
 *  - موجودی: each ingredient's stock, running-low ones marked; receive stock, count it, add, change or remove one.
 *  - دستور تهیه: what one serving of each menu item takes, and how many servings the stock still makes.
 *  - گردش انبار: every change, newest first: served with an order, returned, received, thrown away, counted.
 * A served order (status تحویل‌شده) takes its recipes off the stock on the server; nothing here does that by hand.
 */

const UNIT_LABEL: Record<InventoryUnit, string> = { g: 'گرم', ml: 'میلی‌لیتر', pcs: 'عدد' }
const REASON_LABEL: Record<StockMove['reason'], string> = {
  served: 'سرو شد',
  returned: 'برگشت سفارش',
  received: 'ورود کالا',
  wasted: 'دورریز / کسری',
  counted: 'شمارش',
}

const fa = (n: number, digits = 1) => n.toLocaleString('fa-IR', { maximumFractionDigits: digits })

/** "4.2 کیلوگرم", "250 میلی‌لیتر", "12 عدد": large weights and volumes in kilos and litres. */
export function formatAmount(amount: number, unit: InventoryUnit) {
  const sign = amount < 0 ? '−' : ''
  const value = Math.abs(amount)
  if (unit === 'g' && value >= 1000) return `${sign}${fa(value / 1000, 2)} کیلوگرم`
  if (unit === 'ml' && value >= 1000) return `${sign}${fa(value / 1000, 2)} لیتر`
  return `${sign}${fa(value, 2)} ${UNIT_LABEL[unit]}`
}

/** A change with its sign: the signed number kept left to right on its own, so the sign stays beside it. */
function SignedAmount({ change, unit }: { change: number; unit: InventoryUnit }) {
  const [number, ...rest] = formatAmount(Math.abs(change), unit).split(' ')
  return (
    <>
      <bdi dir="ltr">
        {change > 0 ? '+' : '−'}
        {number}
      </bdi>{' '}
      {rest.join(' ')}
    </>
  )
}

type Tab = 'stock' | 'recipes' | 'moves'

export default function AdminInventoryPage() {
  const [view, setView] = useState<InventoryView | null>(null)
  const [tab, setTab] = useState<Tab>('stock')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setView(await fetchInventory())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری انبار ناموفق بود')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  /** Runs a change on the server; the store comes back whole and replaces what is shown. */
  async function run(action: () => Promise<InventoryView>) {
    setBusy(true)
    setError('')
    try {
      setView(await action())
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموفق بود')
      return false
    } finally {
      setBusy(false)
    }
  }

  const lowCount = view?.ingredients.filter((i) => i.low).length || 0
  const soldOut = view?.items.filter((i) => i.servings === 0).length || 0

  return (
    <div className="campaigns-page inventory-page">
      <div className="inventory-summary">
        <div>
          <strong>{fa(view?.ingredients.length || 0)}</strong>
          <span>ماده در انبار</span>
        </div>
        <div className={lowCount ? 'warn' : ''}>
          <strong>{fa(lowCount)}</strong>
          <span>رو به اتمام</span>
        </div>
        <div className={soldOut ? 'warn' : ''}>
          <strong>{fa(soldOut)}</strong>
          <span>آیتم منو ناموجود</span>
        </div>
      </div>
      {view?.ingredients.some((i) => i.sample) && (
        <p className="inventory-sample-note">
          بعضی موجودی‌ها هنوز نمونه (ساختگی) و «شمارش نشده» هستند. تا وقتی هر ماده را با «شمارش» ثبت نکنید، آن ماده
          سفارش مشتری‌ها را محدود نمی‌کند (ولی با هر سرو از آن کم می‌شود).
        </p>
      )}

      <div className="cats admin-menu-cats" role="tablist">
        {(
          [
            ['stock', 'موجودی'],
            ['recipes', 'دستور تهیه'],
            ['moves', 'گردش انبار'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`cat-btn${tab === key ? ' active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error-text">{error}</p>}
      {!view ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : tab === 'stock' ? (
        <StockTab view={view} busy={busy} run={run} />
      ) : tab === 'recipes' ? (
        <RecipesTab view={view} busy={busy} run={run} />
      ) : (
        <MovesTab moves={view.moves} />
      )}
    </div>
  )
}

type TabProps = { view: InventoryView; busy: boolean; run: (action: () => Promise<InventoryView>) => Promise<boolean> }

// —— موجودی ——

function StockTab({ view, busy, run }: TabProps) {
  // A barista only receives stock; counting, writing off and changing ingredients are the storekeeper's and the
  // manager's (inventory.manage; the server checks the same).
  const manage = useAdminAccess().can('inventory.manage')
  const receive = useAdminAccess().can('inventory.receive')
  const [query, setQuery] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [adding, setAdding] = useState(false)
  // The ingredient being received / counted / changed, and how.
  const [acting, setActing] = useState<{ id: string; mode: 'add' | 'count' | 'edit' } | null>(null)

  const shown = view.ingredients
    .filter((i) => !onlyLow || i.low)
    .filter((i) => !query.trim() || i.name.includes(query.trim()))
    // Running low first, then by name.
    .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name, 'fa'))

  return (
    <>
      <div className="inventory-tools">
        <input
          className="skill-input"
          placeholder="جستجوی ماده…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className={`cat-btn${onlyLow ? ' active' : ''}`} onClick={() => setOnlyLow((v) => !v)}>
          فقط رو به اتمام
        </button>
        {manage && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding((v) => !v)}>
            {adding ? 'بستن' : '+ ماده جدید'}
          </button>
        )}
      </div>

      {adding && (
        <IngredientForm
          busy={busy}
          submitLabel="افزودن به انبار"
          withStock
          onCancel={() => setAdding(false)}
          onSubmit={async (input) => {
            if (await run(() => adminCreateIngredient({ name: input.name, unit: input.unit, lowAt: input.lowAt, stock: input.stock ?? 0, paid: input.paid }))) setAdding(false)
          }}
        />
      )}

      {shown.length === 0 && <p className="empty">ماده‌ای پیدا نشد.</p>}
      <div className="campaign-list inventory-list">
        {shown.map((ingredient) => {
          const mode = acting?.id === ingredient.id ? acting.mode : null
          return (
            <article key={ingredient.id} className={`campaign-card inventory-card${ingredient.low ? ' low' : ''}`}>
              <header>
                <strong>{ingredient.name}</strong>
                {ingredient.sample ? (
                  <span className="inventory-badge muted">شمارش نشده</span>
                ) : ingredient.stock <= 0 ? (
                  <span className="inventory-badge out">تمام شده</span>
                ) : ingredient.low ? (
                  <span className="inventory-badge">رو به اتمام</span>
                ) : null}
              </header>
              <p className="inventory-stock">{formatAmount(ingredient.stock, ingredient.unit)}</p>
              {ingredient.reserved > 0 && (
                <p className="inventory-meta">
                  رزرو سفارش‌های باز: {formatAmount(ingredient.reserved, ingredient.unit)} · آزاد:{' '}
                  {formatAmount(Math.max(0, ingredient.stock - ingredient.reserved), ingredient.unit)}
                </p>
              )}
              <p className="inventory-meta">
                حد هشدار: {formatAmount(ingredient.lowAt, ingredient.unit)} · به‌روز: {formatDate(ingredient.updatedAt)}
              </p>
              <p className="inventory-meta">
                {typeof ingredient.unitCost === 'number' ? `قیمت (میانگین خریدها): ${formatUnitCost(ingredient.unitCost, ingredient.unit)}` : 'قیمت خرید ثبت نشده'}
              </p>
              {mode === 'edit' ? (
                <IngredientForm
                  busy={busy}
                  initial={ingredient}
                  submitLabel="ذخیره"
                  onCancel={() => setActing(null)}
                  onSubmit={async (input) => {
                    const { name, unit, lowAt, unitCost } = input
                    if (await run(() => adminUpdateIngredient(ingredient.id, { name, unit, lowAt, unitCost }))) setActing(null)
                  }}
                />
              ) : mode ? (
                <StockForm
                  ingredient={ingredient}
                  mode={mode}
                  receiveOnly={!manage}
                  busy={busy}
                  onCancel={() => setActing(null)}
                  onSubmit={async (amount, note, paid) => {
                    if (await run(() => adminChangeStock(ingredient.id, mode, amount, note, paid))) setActing(null)
                  }}
                />
              ) : (
                <div className="proposal-actions">
                  {receive && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => setActing({ id: ingredient.id, mode: 'add' })}
                    >
                      {manage ? 'ورود / کسر' : 'ورود کالا'}
                    </button>
                  )}
                  {manage && (
                  <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => setActing({ id: ingredient.id, mode: 'count' })}
                  >
                    شمارش
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => setActing({ id: ingredient.id, mode: 'edit' })}
                  >
                    ویرایش
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => {
                      const used = view.items.filter((m) => m.lines.some((l) => l.ingredientId === ingredient.id))
                      const warning = used.length
                        ? `\nاز دستور تهیهٔ ${used.length.toLocaleString('fa-IR')} آیتم منو هم برداشته می‌شود.`
                        : ''
                      if (confirm(`«${ingredient.name}» از انبار حذف شود؟${warning}`)) {
                        run(() => adminDeleteIngredient(ingredient.id))
                      }
                    }}
                  >
                    حذف
                  </button>
                  </>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}

function IngredientForm({
  initial,
  withStock = false,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Ingredient
  withStock?: boolean
  busy: boolean
  submitLabel: string
  /** `paid` (a new ingredient): what its first stock cost in all. `unitCost` (a change): one unit's cost, null for none. */
  onSubmit: (input: { name: string; unit: InventoryUnit; lowAt: number; stock?: number; paid?: number; unitCost?: number | null }) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initial?.name || '')
  const [unit, setUnit] = useState<InventoryUnit>(initial?.unit || 'g')
  const [lowAt, setLowAt] = useState(String(initial?.lowAt ?? ''))
  const [stock, setStock] = useState('')
  const canBuy = useAdminAccess().can('expenses')
  const [paid, setPaid] = useState('')
  // The cost is shown and asked for a kilo, a litre or a piece (costs.ts); the server keeps one gram's.
  const costBefore = typeof initial?.unitCost === 'number' ? String(Math.round(initial.unitCost * PRICED_PER[initial.unit])) : ''
  const [price, setPrice] = useState(costBefore)

  function submit(e: FormEvent) {
    e.preventDefault()
    onSubmit({
      name: name.trim(),
      unit,
      lowAt: Number(lowAt) || 0,
      ...(withStock ? { stock: Number(stock) || 0, ...(Number(paid) > 0 ? { paid: Number(paid) } : {}) } : {}),
      // Sent only when changed, so a cost with more decimals than shown is not rounded by opening the form.
      ...(!withStock && (price !== costBefore || unit !== initial?.unit) ? { unitCost: price === '' ? null : Number(price) / PRICED_PER[unit] } : {}),
    })
  }

  return (
    <form className="campaign-form inventory-form" onSubmit={submit}>
      <label>
        <span>نام ماده</span>
        <input className="skill-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </label>
      <label>
        <span>واحد</span>
        <select className="skill-input" value={unit} onChange={(e) => setUnit(e.target.value as InventoryUnit)}>
          <option value="g">گرم</option>
          <option value="ml">میلی‌لیتر</option>
          <option value="pcs">عدد</option>
        </select>
      </label>
      {withStock && (
        <label>
          <span>موجودی فعلی ({UNIT_LABEL[unit]})</span>
          <input
            className="skill-input"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            dir="ltr"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />
        </label>
      )}
      {withStock && canBuy && (
        <label>
          <span>مبلغ خرید این موجودی (تومان، اختیاری)</span>
          <input className="skill-input" inputMode="numeric" dir="ltr" value={paid} onChange={latinInput((v) => setPaid(v.replace(/[^0-9]/g, '')))} placeholder="0" />
          {Number(paid) > 0 && <small className="expense-amount-words">{formatPrice(Number(paid))} · به‌عنوان هزینه هم ثبت می‌شود</small>}
        </label>
      )}
      {!withStock && (
        <label>
          <span>قیمت هر {PRICED_UNIT[unit]} (تومان)</span>
          <input className="skill-input" inputMode="numeric" dir="ltr" value={price} onChange={latinInput((v) => setPrice(v.replace(/[^0-9]/g, '')))} placeholder="ثبت نشده" />
          <small className="inventory-meta">با هر خریدی که مبلغش ثبت شود، خودش میانگین‌گیری می‌شود؛ این‌جا فقط برای اصلاح دستی است.</small>
        </label>
      )}
      <label>
        <span>حد هشدار ({UNIT_LABEL[unit]})</span>
        <input
          className="skill-input"
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          dir="ltr"
          value={lowAt}
          onChange={(e) => setLowAt(e.target.value)}
        />
      </label>
      <div className="proposal-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {busy ? '…' : submitLabel}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  )
}

/** Receiving (or, negative, throwing away) an amount; or entering what a count found on the shelf. */
function StockForm({
  ingredient,
  mode,
  receiveOnly = false,
  busy,
  onSubmit,
  onCancel,
}: {
  ingredient: Ingredient
  mode: 'add' | 'count'
  /** Receiving only (a barista): a positive amount, no write-off. */
  receiveOnly?: boolean
  busy: boolean
  onSubmit: (amount: number, note: string, paid?: number) => void
  onCancel: () => void
}) {
  const [amount, setAmount] = useState(mode === 'count' ? String(Math.max(0, ingredient.stock)) : '')
  const [note, setNote] = useState('')
  const canBuy = useAdminAccess().can('expenses')
  const [paid, setPaid] = useState('')
  const unit = UNIT_LABEL[ingredient.unit]
  // A purchase: what came in and what was paid for it. The cost it gives, and the average it moves to.
  const buying = mode === 'add' && Number(amount) > 0 && Number(paid) > 0
  return (
    <form
      className="campaign-form inventory-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(Number(amount), note, buying ? Number(paid) : undefined)
      }}
    >
      <label>
        <span>
          {mode === 'count'
            ? `موجودی شمارش‌شده (${unit})`
            : receiveOnly
              ? `مقدار ورودی (${unit})`
              : `مقدار ورودی (${unit}) — برای دورریز یا کسری، منفی بنویسید`}
        </span>
        <input
          className="skill-input"
          type="number"
          inputMode="decimal"
          step="any"
          {...(mode === 'count' ? { min: 0 } : receiveOnly ? { min: 0.001 } : {})}
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          autoFocus
          required
        />
      </label>
      {canBuy && mode === 'add' && !(Number(amount) < 0) && (
        <label>
          <span>مبلغ پرداختی برای این مقدار (تومان، اختیاری)</span>
          <input className="skill-input" inputMode="numeric" dir="ltr" value={paid} onChange={latinInput((v) => setPaid(v.replace(/[^0-9]/g, '')))} placeholder="0" />
          {buying && (
            <small className="expense-amount-words">
              این خرید: {formatUnitCost(Number(paid) / Number(amount), ingredient.unit)} · میانگین جدید:{' '}
              {formatUnitCost(averageCost(ingredient.stock, ingredient.unitCost, Number(amount), Number(paid)), ingredient.unit)} · به‌عنوان هزینه هم ثبت
              می‌شود
            </small>
          )}
        </label>
      )}
      <label>
        <span>یادداشت (اختیاری)</span>
        <input
          className="skill-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={120}
          placeholder={mode === 'count' ? 'مثلاً شمارش آخر هفته' : 'مثلاً خرید از تأمین‌کننده'}
        />
      </label>
      <div className="proposal-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy || amount === ''}>
          {busy ? '…' : 'ثبت'}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  )
}

// —— دستور تهیه ——

function RecipesTab({ view, busy, run }: TabProps) {
  const manage = useAdminAccess().can('inventory.manage')
  const categories = useMemo(() => [...new Set(view.items.map((i) => i.category))], [view.items])
  const [category, setCategory] = useState('همه')
  const [editing, setEditing] = useState<string | null>(null)
  const byId = useMemo(() => new Map(view.ingredients.map((i) => [i.id, i])), [view.ingredients])
  const shown = category === 'همه' ? view.items : view.items.filter((i) => i.category === category)

  return (
    <>
      <div className="cats admin-menu-cats">
        {['همه', ...categories].map((c) => (
          <button key={c} type="button" className={`cat-btn${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="campaign-list inventory-list">
        {shown.map((item) => (
          <article key={item.id} className={`campaign-card inventory-card${item.servings === 0 ? ' low' : ''}`}>
            <header>
              <strong>{item.name}</strong>
              {item.servings === null ? (
                <span className="inventory-badge muted">بدون دستور</span>
              ) : item.servings === 0 ? (
                <span className="inventory-badge out">ناموجود</span>
              ) : (
                <span className={`inventory-badge${item.servings <= 5 ? '' : ' ok'}`}>
                  {fa(item.servings, 0)} سرو دیگر
                </span>
              )}
            </header>
            {editing === item.id ? (
              <RecipeEditor
                lines={item.lines}
                ingredients={view.ingredients.filter((ingredient) => (ingredient.department ?? 'bar') === item.department)}
                busy={busy}
                onCancel={() => setEditing(null)}
                onSave={async (lines) => {
                  if (await run(() => adminSaveRecipe(item.id, lines))) setEditing(null)
                }}
              />
            ) : (
              <>
                {item.lines.length ? (
                  <ul className="recipe-lines">
                    {item.lines.map((line) => {
                      const ingredient = byId.get(line.ingredientId)
                      const short = ingredient ? ingredient.stock < line.qty : false
                      return (
                        <li key={line.ingredientId} className={short ? 'short' : ''}>
                          <span>{ingredient?.name || 'مادهٔ حذف‌شده'}</span>
                          <span>{ingredient ? formatAmount(line.qty, ingredient.unit) : fa(line.qty)}</span>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="inventory-meta">این آیتم چیزی از انبار کم نمی‌کند.</p>
                )}
                {manage && (
                  <div className="proposal-actions">
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(item.id)}>
                      ویرایش دستور
                    </button>
                  </div>
                )}
              </>
            )}
          </article>
        ))}
      </div>
    </>
  )
}

function RecipeEditor({
  lines,
  ingredients,
  busy,
  onSave,
  onCancel,
}: {
  lines: RecipeLine[]
  ingredients: Ingredient[]
  busy: boolean
  onSave: (lines: RecipeLine[]) => void
  onCancel: () => void
}) {
  const [rows, setRows] = useState(() => lines.map((l) => ({ ingredientId: l.ingredientId, qty: String(l.qty) })))
  const sorted = useMemo(() => [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'fa')), [ingredients])
  const unitOf = (id: string) => UNIT_LABEL[ingredients.find((i) => i.id === id)?.unit || 'g']
  const set = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)))

  return (
    <form
      className="recipe-editor"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(rows.filter((r) => r.ingredientId).map((r) => ({ ingredientId: r.ingredientId, qty: Number(r.qty) })))
      }}
    >
      {rows.map((row, index) => (
        <div key={index} className="recipe-row">
          <select
            className="skill-input"
            value={row.ingredientId}
            onChange={(e) => set(index, { ingredientId: e.target.value })}
            required
          >
            <option value="">انتخاب ماده…</option>
            {sorted.map((i) => (
              <option key={i.id} value={i.id} disabled={rows.some((r, j) => j !== index && r.ingredientId === i.id)}>
                {i.name}
              </option>
            ))}
          </select>
          <input
            className="skill-input"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            dir="ltr"
            value={row.qty}
            onChange={(e) => set(index, { qty: e.target.value })}
            aria-label="مقدار برای یک سرو"
            required
          />
          <span className="recipe-unit">{row.ingredientId ? unitOf(row.ingredientId) : ''}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="حذف این ماده"
            onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setRows((prev) => [...prev, { ingredientId: '', qty: '' }])}
      >
        + افزودن ماده
      </button>
      <div className="proposal-actions">
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {busy ? '…' : 'ذخیره دستور'}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  )
}

// —— گردش انبار ——

function MovesTab({ moves }: { moves: StockMove[] }) {
  if (moves.length === 0) return <p className="empty">هنوز تغییری ثبت نشده.</p>
  return (
    <ul className="stock-moves">
      {moves.map((move) => (
        <li key={move.id} className={move.change < 0 ? 'out' : 'in'}>
          <div>
            <strong>{move.name}</strong>
            <span>
              {REASON_LABEL[move.reason] || move.reason}
              {move.paid ? ` · خرید ${formatPrice(move.paid)}` : ''}
              {move.note ? ` · ${move.note}` : ''}
            </span>
          </div>
          <div className="stock-move-amount">
            <strong>
              <SignedAmount change={move.change} unit={move.unit} />
            </strong>
            <span>
              {formatDate(move.at)} {formatTime(move.at)} · مانده {formatAmount(move.after, move.unit)}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
