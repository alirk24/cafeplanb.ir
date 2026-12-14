import { useState } from 'react'
import { adminDeleteInvite, adminFetchInvites, adminUpdateInvite } from '../api'
import type { AdminInviteRow } from '../types'
import { formatDate, formatTime } from '../utils'
import { usePagedList } from '../usePaging'

/** One page of the invites and join requests, a page at a time as the list scrolls. */
const readInvites = (offset: number, count: number) =>
  adminFetchInvites({ offset, count }).then((d) => ({ items: d.invites, hasMore: Boolean(d.hasMore) }))
const inviteKey = (item: AdminInviteRow) => `${item.type}:${item.projectId}:${item.id}`

export default function AdminInvitesPage() {
  const { items: invites, hasMore, loading, error, setError, reload: load, endRef } = usePagedList(
    readInvites,
    inviteKey,
  )
  const [editId, setEditId] = useState<string | null>(null)
  const [message, setMessage] = useState('')


  async function toggleApprove(item: AdminInviteRow) {
    try {
      await adminUpdateInvite(item.id, {
        type: item.type,
        projectId: item.projectId,
        approved: item.approved === false,
      })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تایید ناموفق')
    }
  }

  async function saveMessage(item: AdminInviteRow) {
    try {
      await adminUpdateInvite(item.id, {
        type: item.type,
        projectId: item.projectId,
        message,
      })
      setEditId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموفق')
    }
  }

  async function remove(item: AdminInviteRow) {
    if (!confirm('این دعوت حذف شود؟')) return
    try {
      await adminDeleteInvite(item.id, { type: item.type, projectId: item.projectId })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف ناموفق')
    }
  }

  return (
    <div>
      <h2 className="admin-section-title">دعوت‌ها</h2>
      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : invites.length === 0 ? (
        <p className="empty">دعوتی نیست.</p>
      ) : (
        <div className="order-list">
          {invites.map((item) => (
            <article key={`${item.type}-${item.id}`} className="order-card">
              <header>
                <div>
                  <strong>{item.projectTitle}</strong>
                  <div style={{ fontSize: '0.85rem', color: 'var(--navy-muted)' }}>
                    {item.type === 'project' ? 'دعوت پروژه' : 'پیشنهاد همکاری'} · از {item.ownerName}
                    {item.toName ? ` → ${item.toName}` : ''} · {formatDate(item.createdAt)}{' '}
                    {formatTime(item.createdAt)}
                  </div>
                </div>
                <span className={`badge ${item.approved === false ? 'cancelled' : 'done'}`}>
                  {item.approved === false ? 'در انتظار تایید' : 'تایید شده'}
                </span>
              </header>

              {editId === item.id ? (
                <div className="admin-edit-grid">
                  <textarea
                    className="skill-input collab-textarea"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={3}
                  />
                  <div className="order-actions">
                    <button className="btn btn-primary btn-sm" type="button" onClick={() => saveMessage(item)}>
                      ذخیره
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditId(null)}>
                      انصراف
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p style={{ margin: '0.45rem 0', lineHeight: 1.6 }}>{item.message}</p>
                  <div style={{ fontSize: '0.85rem', color: 'var(--navy-muted)' }}>
                    وضعیت کاربر: {item.status}
                  </div>
                  <div className="order-actions">
                    <button className="btn btn-primary btn-sm" type="button" onClick={() => toggleApprove(item)}>
                      {item.approved === false ? 'تایید' : 'لغو تایید'}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => {
                        setEditId(item.id)
                        setMessage(item.message)
                      }}
                    >
                      ویرایش
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => remove(item)}>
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
