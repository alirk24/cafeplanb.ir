import { useState } from 'react'
import { adminDeleteProfile, adminFetchProfiles, adminUpdateProfile } from '../api'
import type { SkillProfile } from '../types'
import { formatDate, formatTime } from '../utils'
import { usePagedList } from '../usePaging'

/** One page of the skill profiles, a page at a time as the list scrolls. */
const readProfiles = (offset: number, count: number) =>
  adminFetchProfiles({ offset, count }).then((d) => ({ items: d.profiles, hasMore: Boolean(d.hasMore) }))
const profileKey = (p: SkillProfile) => p.id

export default function AdminSkillsPage() {
  const { items: profiles, hasMore, loading, error, setError, reload: load, endRef } = usePagedList(
    readProfiles,
    profileKey,
  )
  const [editId, setEditId] = useState<string | null>(null)
  const [draft, setDraft] = useState({ name: '', contact: '', skillName: '' })


  function startEdit(p: SkillProfile) {
    setEditId(p.id)
    setDraft({ name: p.name, contact: p.contact || '', skillName: p.skillName })
  }

  async function saveEdit(id: string) {
    try {
      await adminUpdateProfile(id, draft)
      setEditId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموفق')
    }
  }

  async function toggleApprove(p: SkillProfile) {
    try {
      await adminUpdateProfile(p.id, { approved: p.approved === false })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تایید ناموفق')
    }
  }

  async function remove(id: string) {
    if (!confirm('این پروفایل مهارت حذف شود؟')) return
    try {
      await adminDeleteProfile(id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف ناموفق')
    }
  }

  return (
    <div>
      <h2 className="admin-section-title">مهارت‌ها / پروفایل‌ها</h2>
      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : profiles.length === 0 ? (
        <p className="empty">پروفایلی نیست.</p>
      ) : (
        <div className="order-list">
          {profiles.map((p) => (
            <article key={p.id} className="order-card">
              <header>
                <div>
                  <strong>{p.name}</strong>
                  <div style={{ fontSize: '0.85rem', color: 'var(--navy-muted)' }}>
                    {p.skillName} · {formatDate(p.createdAt)} {formatTime(p.createdAt)}
                  </div>
                </div>
                <span className={`badge ${p.approved === false ? 'cancelled' : 'done'}`}>
                  {p.approved === false ? 'در انتظار تایید' : 'تایید شده'}
                </span>
              </header>

              {editId === p.id ? (
                <div className="admin-edit-grid">
                  <input
                    className="skill-input"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    placeholder="نام"
                  />
                  <input
                    className="skill-input"
                    value={draft.contact}
                    onChange={(e) => setDraft((d) => ({ ...d, contact: e.target.value }))}
                    placeholder="تماس"
                  />
                  <input
                    className="skill-input"
                    value={draft.skillName}
                    onChange={(e) => setDraft((d) => ({ ...d, skillName: e.target.value }))}
                    placeholder="مهارت"
                  />
                  <div className="order-actions">
                    <button className="btn btn-primary btn-sm" type="button" onClick={() => saveEdit(p.id)}>
                      ذخیره
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditId(null)}>
                      انصراف
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p style={{ margin: '0.4rem 0', fontSize: '0.9rem' }}>{p.contact || '—'}</p>
                  <ul style={{ margin: 0, paddingInlineStart: '1.1rem' }}>
                    {Object.entries(p.answers || {}).map(([k, v]) => (
                      <li key={k}>{v}</li>
                    ))}
                  </ul>
                  <div className="order-actions">
                    <button className="btn btn-primary btn-sm" type="button" onClick={() => toggleApprove(p)}>
                      {p.approved === false ? 'تایید' : 'لغو تایید'}
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => startEdit(p)}>
                      ویرایش
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => remove(p.id)}>
                      حذف
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
          {hasMore && <div ref={endRef} className="list-end" aria-hidden />}
        </div>
      )}
    </div>
  )
}
