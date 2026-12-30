import { useEffect, useState } from 'react'
import { recommendationsPanel, type PairRule, type RecommendationPanel } from '../api'
import { formatPrice } from '../utils'
import '../components/Recommendations.css'

const empty: PairRule = { source: '', target: '', message: '', priority: 1, active: true }
const number = (value: number) => value.toLocaleString('fa-IR', { maximumFractionDigits: 1 })

export default function RecommendationsPage() {
  const [panel, setPanel] = useState<RecommendationPanel>()
  const [draft, setDraft] = useState(empty)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  useEffect(() => {
    recommendationsPanel().then(setPanel).catch(reason => setError(reason.message))
  }, [])

  async function change(action: string, fields: object) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await recommendationsPanel({ ...fields, action, revision: panel?.revision })
      setPanel(updated)
      setNotice('ذخیره شد')
      if (action === 'save' || action === 'remove') {
        setDraft(empty)
        setEditing(false)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ذخیره انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  if (!panel) return <p className="empty">{error || 'در حال بارگذاری…'}</p>
  const { stats, rules, menu, enabled, limit, dismissalMinutes } = panel
  const name = (id: string) => menu.find(item => item.id === id)?.name
  const options = (exclude = '') => menu.filter(item => item.id !== exclude).map(item => (
    <option key={item.id} value={item.id}>{item.name} · {item.category} · {item.department === 'kitchen' ? 'غذا' : 'بار'}</option>
  ))
  const suggestions = panel.suggestions.filter(pair => !filter || pair.source === filter)
  const start = Math.min(page, Math.max(0, Math.ceil(suggestions.length / 8) - 1)) * 8
  const duplicate = !editing && rules.some(rule => rule.source === draft.source && rule.target === draft.target)
  return (
    <main className="pair-admin">
      <h1>پیشنهادهای منو</h1>
      <section>
        <div className="pair-controls">
          <label><input type="checkbox" checked={enabled} disabled={busy}
            onChange={event => change('settings', { enabled: event.target.checked, limit })} /> نمایش در سبد خرید</label>
          <label>حداکثر تعداد
            <select value={limit} disabled={busy}
              onChange={event => change('settings', { enabled, limit: Number(event.target.value) })}>
              {[1, 2, 3].map(value => <option key={value} value={value}>{number(value)}</option>)}
            </select>
          </label>
          <label>مدت پنهان ماندن پس از «فعلاً نه»
            <select value={dismissalMinutes} disabled={busy}
              onChange={event => change('settings', { enabled, limit, dismissalMinutes: Number(event.target.value) })}>
              <option value={15}>۱۵ دقیقه (پیش‌فرض)</option>
              <option value={30}>۳۰ دقیقه</option>
              <option value={60}>۱ ساعت</option>
              <option value={180}>۳ ساعت</option>
              <option value={1440}>۲۴ ساعت</option>
              <option value={0}>تا بستن این تب</option>
            </select>
          </label>
        </div>
        <dl>
          <div><dt>نمایش کارت</dt><dd>{number(stats.shown)}</dd></div>
          <div><dt>افزودن به سبد</dt><dd>{number(stats.added)}</dd></div>
          <div><dt>نرخ افزودن</dt><dd>{number(stats.shown ? 100 * stats.added / stats.shown : 0)}٪</dd></div>
          <div><dt>فروش پیشنهادی</dt><dd>{formatPrice(stats.sales)}</dd></div>
          <div><dt>سود ناخالص برآوردی</dt><dd>{formatPrice(stats.profit)}</dd></div>
        </dl>
        <small>فروش برای یک واحد از هر پیشنهاد پذیرفته‌شده در سفارش تحویل‌شده، پس از تخفیف، محاسبه می‌شود.</small>
        {stats.unknown > 0 && <p>{number(stats.unknown)} مورد با هزینه نامشخص در سود حساب نشده است.</p>}
      </section>
      <div className="pair-feedback" role="status">{error || notice}</div>
      <section id="pair-editor">
        <h2>{editing ? 'ویرایش پیشنهاد' : 'پیشنهاد دستی'}</h2>
        <form onSubmit={event => { event.preventDefault(); void change('save', draft) }}>
          <label>محصول اصلی<select required disabled={editing} value={draft.source}
            onChange={event => setDraft({ ...draft, source: event.target.value, target: '' })}>
            <option value="">انتخاب محصول</option>{options()}
          </select></label>
          <label>محصول پیشنهادی<select required disabled={editing || !draft.source} value={draft.target}
            onChange={event => setDraft({ ...draft, target: event.target.value })}>
            <option value="">انتخاب محصول</option>{options(draft.source)}
          </select></label>
          <label>متن اختیاری<input value={draft.message} maxLength={80} placeholder="مثلاً با شکلات داغ می‌چسبه"
            onChange={event => setDraft({ ...draft, message: event.target.value })} /></label>
          <label>اولویت (۱ بالاترین)<input type="number" required min="1" max="99" value={draft.priority || ''}
            onChange={event => setDraft({ ...draft, priority: Number(event.target.value) })} /></label>
          <label><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} /> فعال</label>
          <div className="pair-controls">
            <button className="btn btn-primary" disabled={busy || duplicate}>ذخیره پیشنهاد</button>
            {editing && <button type="button" className="btn btn-ghost" onClick={() => { setDraft(empty); setEditing(false) }}>انصراف</button>}
          </div>
          {duplicate && <small>این ترکیب قبلاً ثبت شده است. از فهرست پایین ویرایشش کنید.</small>}
        </form>
      </section>
      <section>
        <h2>پیشنهادهای ثبت‌شده ({number(rules.length)})</h2>
        {!rules.length && <p>هنوز پیشنهادی ثبت نشده است.</p>}
        {rules.map(rule => <article key={rule.source + ':' + rule.target}>
          <div><strong>{name(rule.source)} ← {name(rule.target)}</strong>
            <small>{rule.rejected ? 'رد شده' : rule.active ? 'فعال' : 'غیرفعال'} · {rule.automatic ? 'هوشمند' : 'دستی'} · اولویت {number(rule.priority)}</small>
            {rule.message && <small>{rule.message}</small>}</div>
          <button className="btn btn-ghost" disabled={busy} onClick={() => {
            setDraft(rule)
            setEditing(true)
            document.getElementById('pair-editor')?.scrollIntoView({ block: 'center' })
          }}>ویرایش</button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => change('remove', rule)}>حذف</button>
        </article>)}
      </section>
      <section>
        <h2>پیشنهادهای هوشمند ({number(suggestions.length)})</h2>
        <p>از سفارش‌های تحویل‌شده، با حداقل ۵ سفارش محصول اصلی و ۳ خرید مشترک. فقط پس از تأیید نمایش داده می‌شوند.</p>
        <select aria-label="فیلتر محصول اصلی" value={filter} onChange={event => { setFilter(event.target.value); setPage(0) }}>
          <option value="">همه محصولات</option>{options()}
        </select>
        {!suggestions.length && <p>ترکیب تازه‌ای برای بررسی وجود ندارد.</p>}
        {suggestions.slice(start, start + 8).map(pair => <article key={pair.source + ':' + pair.target}>
          <div><strong>{name(pair.source)} ← {name(pair.target)}</strong>
            <small>{number(pair.count)} از {number(pair.total)} سفارش · {number(100 * pair.count / pair.total)}٪</small></div>
          <button className="btn btn-primary" disabled={busy} onClick={() => change('approve', pair)}>تأیید</button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => change('reject', pair)}>رد</button>
        </article>)}
        {suggestions.length > 8 && <div className="pair-controls">
          <button className="btn btn-ghost" disabled={!start} onClick={() => setPage(start / 8 - 1)}>قبلی</button>
          <button className="btn btn-ghost" disabled={start + 8 >= suggestions.length} onClick={() => setPage(start / 8 + 1)}>بعدی</button>
        </div>}
      </section>
    </main>
  )
}
