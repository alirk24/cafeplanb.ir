import { useEffect, useState, type FormEvent } from 'react'
import { adminFetchXpRules, adminSaveXpRules, type XpActivity } from '../api'

/**
 * The owner's "امتیازها" page (product owner, 2026-11-24): each activity that earns members XP, what it is, and
 * how many points it is worth. The first is inviting someone who signs up with your code; more will be added.
 * A change applies from then on; points already given stay as they are.
 */
export default function AdminXpPage() {
  const [activities, setActivities] = useState<XpActivity[] | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    adminFetchXpRules().then(
      (r) => {
        if (!live) return
        setActivities(r.activities)
        setDrafts(Object.fromEntries(r.activities.map((a) => [a.key, String(a.points)])))
      },
      (e) => live && setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود'),
    )
    return () => {
      live = false
    }
  }, [])

  // Only what changed is sent; a field left empty or not a whole number is not accepted.
  const changed = (activities || []).filter((a) => drafts[a.key] !== String(a.points))
  const invalid = changed.some((a) => !/^\d+$/.test(drafts[a.key] ?? ''))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!changed.length || invalid) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const r = await adminSaveXpRules(Object.fromEntries(changed.map((a) => [a.key, Number(drafts[a.key])])))
      setActivities((list) => (list || []).map((a) => ({ ...a, points: r.points[a.key] ?? a.points })))
      setNotice('امتیازها ذخیره شد؛ از این به بعد همین مقدارها داده می‌شود.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ذخیره ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  if (!activities) return error ? <p className="error-text">{error}</p> : <p className="empty">در حال بارگذاری…</p>

  return (
    <form className="xp-rules" onSubmit={save}>
      <p className="xp-rules-intro">
        هر فعالیت چند امتیاز (XP) به عضو می‌دهد. تغییر از همین حالا به بعد حساب می‌شود و امتیازهای داده‌شده عوض نمی‌شوند.
      </p>
      <div className="xp-rules-list">
        {activities.map((a) => (
          <article key={a.key} className="campaign-card xp-rule">
            <div>
              <strong>{a.label}</strong>
              <p>{a.description}</p>
            </div>
            <label className="xp-rule-points">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={drafts[a.key] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [a.key]: e.target.value }))}
                aria-label={`امتیاز ${a.label}`}
                dir="ltr"
              />
              <span>XP</span>
            </label>
          </article>
        ))}
      </div>
      {error && <p className="error-text">{error}</p>}
      {notice && <p className="compose-feedback">{notice}</p>}
      <button className="btn btn-primary" type="submit" disabled={saving || !changed.length || invalid}>
        {saving ? 'در حال ذخیره…' : 'ذخیره امتیازها'}
      </button>
    </form>
  )
}
