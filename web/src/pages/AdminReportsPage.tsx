import { useCallback, useEffect, useState } from 'react'
import { adminFetchReports, adminUpdateReport, type MemberReport } from '../api'
import { formatDate, formatTime } from '../utils'

/**
 * Staff: members' reports about other members (product owner, 2026-11-22), newest first. Each shows who was
 * reported (and how many reports they have in all), why, what the reporter wrote and the message reported, as it
 * was. The staff mark it reviewed, with a note if they like; they act on the account elsewhere (members' pages).
 */
export default function AdminReportsPage() {
  const [reports, setReports] = useState<MemberReport[] | null>(null)
  const [filter, setFilter] = useState<'new' | 'all'>('new')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setReports((await adminFetchReports()).reports)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری گزارش‌ها ناموفق بود')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function mark(report: MemberReport, status: 'new' | 'reviewed') {
    setBusy(report.id)
    try {
      await adminUpdateReport(report.id, status, notes[report.id] ?? report.staffNote ?? '')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموفق بود')
    } finally {
      setBusy(null)
    }
  }

  const fresh = reports?.filter((r) => r.status === 'new').length || 0
  const shown = (reports || []).filter((r) => filter === 'all' || r.status === 'new')

  return (
    <div className="campaigns-page">
      <div className="cats admin-menu-cats">
        <button type="button" className={`cat-btn${filter === 'new' ? ' active' : ''}`} onClick={() => setFilter('new')}>
          بررسی‌نشده ({fresh.toLocaleString('fa-IR')})
        </button>
        <button type="button" className={`cat-btn${filter === 'all' ? ' active' : ''}`} onClick={() => setFilter('all')}>
          همه ({(reports?.length || 0).toLocaleString('fa-IR')})
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {!reports ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : shown.length === 0 ? (
        <p className="empty">{filter === 'new' ? 'گزارش بررسی‌نشده‌ای نیست.' : 'هنوز گزارشی نیامده.'}</p>
      ) : (
        <div className="campaign-list">
          {shown.map((report) => (
            <article key={report.id} className={`campaign-card report-card${report.status === 'new' ? ' fresh' : ''}`}>
              <header>
                <strong>{report.aboutName}</strong>
                <span className="inventory-badge out">{report.reasonLabel}</span>
              </header>
              <p className="inventory-meta">
                {report.aboutContact && (
                  <>
                    <bdi>{report.aboutContact}</bdi>
                    {' · '}
                  </>
                )}
                {report.aboutCount > 1 ? `${report.aboutCount.toLocaleString('fa-IR')} گزارش در کل` : 'اولین گزارش'}
              </p>
              <p className="inventory-meta">
                از {report.fromName} · {formatDate(report.createdAt)} {formatTime(report.createdAt)}
              </p>
              {report.details && <p className="report-details">{report.details}</p>}
              {report.message && (
                <blockquote className="report-message">
                  <span>پیام گزارش‌شده ({formatTime(report.message.createdAt)}):</span>
                  {report.message.text ||
                    (report.message.attachment === 'voice'
                      ? '🎤 پیام صوتی'
                      : report.message.attachment === 'file'
                        ? '📎 فایل'
                        : report.message.attachment
                          ? '📷 عکس یا ویدیو'
                          : '—')}
                </blockquote>
              )}
              <input
                className="skill-input"
                placeholder="یادداشت کافه (اختیاری)"
                value={notes[report.id] ?? report.staffNote ?? ''}
                onChange={(e) => setNotes((prev) => ({ ...prev, [report.id]: e.target.value }))}
                maxLength={500}
              />
              <div className="proposal-actions">
                {report.status === 'new' ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy === report.id}
                    onClick={() => mark(report, 'reviewed')}
                  >
                    {busy === report.id ? '…' : 'بررسی شد'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy === report.id}
                    onClick={() => mark(report, 'new')}
                  >
                    برگرداندن به بررسی‌نشده
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
