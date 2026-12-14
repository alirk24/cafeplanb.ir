import { useState, type FormEvent } from 'react'
import {
  adminCreateCampaign,
  adminDeleteCampaign,
  adminFetchCampaigns,
  adminUpdateCampaign,
  type CampaignInput,
} from '../api'
import type { Campaign } from '../types'
import { formatPrice } from '../utils'
import { usePagedList } from '../usePaging'

/** One page of the campaigns, newest first, a page at a time as the list scrolls. */
const readCampaigns = (offset: number, count: number) =>
  adminFetchCampaigns({ offset, count }).then((d) => ({ items: d.campaigns, hasMore: Boolean(d.hasMore) }))
const campaignKey = (c: Campaign) => c.id

type Draft = { title: string; code: string; type: 'percent' | 'amount'; value: string; maxUses: string }
const EMPTY: Draft = { title: '', code: '', type: 'percent', value: '', maxUses: '' }

function draftOf(c: Campaign): Draft {
  return { title: c.title, code: c.code, type: c.type, value: String(c.value), maxUses: c.maxUses == null ? '' : String(c.maxUses) }
}

function inputOf(draft: Draft): CampaignInput {
  return {
    title: draft.title.trim(),
    code: draft.code.trim().toUpperCase(),
    type: draft.type,
    value: Number(draft.value),
    // An empty cap means the code works for any number of orders.
    maxUses: draft.maxUses.trim() === '' ? null : Number(draft.maxUses),
  }
}

/** What a campaign takes off, in words. */
function discountText(c: Pick<Campaign, 'type' | 'value'>) {
  return c.type === 'percent' ? `${c.value.toLocaleString('fa-IR')}٪ از جمع سفارش` : formatPrice(c.value)
}

/**
 * Staff: the list of promotions ("تبلیغات"). Each has a code customers type at checkout, a discount that is a
 * percentage or a fixed amount, and an optional cap on how many orders may use it. One form adds a campaign
 * or, after "ویرایش", changes the one picked.
 */
export default function AdminCampaignsPage() {
  const { items: campaigns, hasMore, loading, error, setError, reload: load, endRef } = usePagedList(
    readCampaigns,
    campaignKey,
  )
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [editId, setEditId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)


  function reset() {
    setDraft(EMPTY)
    setEditId(null)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (editId) await adminUpdateCampaign(editId, inputOf(draft))
      else await adminCreateCampaign(inputOf(draft))
      reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ذخیره ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function remove(c: Campaign) {
    if (!confirm(`تبلیغ «${c.title}» و کد ${c.code} حذف شود؟ سفارش‌های قبلی تخفیف‌شان را نگه می‌دارند.`)) return
    setBusy(true)
    try {
      await adminDeleteCampaign(c.id)
      if (editId === c.id) reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حذف ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  const set = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }))

  return (
    <div className="campaigns-page">
      <form className="campaign-form" onSubmit={save}>
        <h2>{editId ? 'ویرایش تبلیغ' : 'تبلیغ جدید'}</h2>
        <label>
          <span>عنوان</span>
          <input
            className="skill-input"
            value={draft.title}
            onChange={(e) => set({ title: e.target.value })}
            maxLength={60}
            placeholder="مثلاً تخفیف افتتاحیه"
            required
          />
        </label>
        <label>
          <span>کد تخفیف</span>
          <input
            className="skill-input"
            value={draft.code}
            onChange={(e) => set({ code: e.target.value.toUpperCase() })}
            maxLength={20}
            placeholder="مثلاً PLANB10"
            dir="ltr"
            required
          />
        </label>
        <label>
          <span>نوع تخفیف</span>
          <select
            className="skill-input"
            value={draft.type}
            onChange={(e) => set({ type: e.target.value === 'amount' ? 'amount' : 'percent' })}
          >
            <option value="percent">درصدی</option>
            <option value="amount">مبلغ ثابت (تومان)</option>
          </select>
        </label>
        <label>
          <span>{draft.type === 'percent' ? 'درصد (۱ تا ۱۰۰)' : 'مبلغ به تومان'}</span>
          <input
            className="skill-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={draft.type === 'percent' ? 100 : undefined}
            value={draft.value}
            onChange={(e) => set({ value: e.target.value })}
            dir="ltr"
            required
          />
        </label>
        <label>
          <span>سقف تعداد استفاده (خالی = بدون سقف)</span>
          <input
            className="skill-input"
            type="number"
            inputMode="numeric"
            min={1}
            value={draft.maxUses}
            onChange={(e) => set({ maxUses: e.target.value })}
            dir="ltr"
          />
        </label>
        {error && <p className="error-text">{error}</p>}
        <div className="proposal-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? '…' : editId ? 'ذخیره تغییرات' : 'افزودن تبلیغ'}
          </button>
          {editId && (
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={reset}>
              انصراف
            </button>
          )}
        </div>
      </form>

      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : campaigns.length === 0 ? (
        <p className="empty">هنوز تبلیغی ساخته نشده است.</p>
      ) : (
        <div className="campaign-list">
          {campaigns.map((c) => {
            const full = c.maxUses != null && c.usedCount >= c.maxUses
            return (
              <article key={c.id} className={`campaign-card${editId === c.id ? ' editing' : ''}`}>
                <header>
                  <strong>{c.title}</strong>
                  <code dir="ltr">{c.code}</code>
                </header>
                <p>تخفیف: {discountText(c)}</p>
                <p className={full ? 'campaign-full' : ''}>
                  استفاده‌شده: {c.usedCount.toLocaleString('fa-IR')}
                  {c.maxUses != null ? ` از ${c.maxUses.toLocaleString('fa-IR')}` : ' (بدون سقف)'}
                  {full ? ' · ظرفیت تمام شده' : ''}
                </p>
                <div className="proposal-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => {
                      setEditId(c.id)
                      setDraft(draftOf(c))
                      setError('')
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  >
                    ویرایش
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(c)}>
                    حذف
                  </button>
                </div>
              </article>
            )
          })}
          {hasMore && <div ref={endRef} className="list-end" aria-hidden />}
        </div>
      )}
    </div>
  )
}
