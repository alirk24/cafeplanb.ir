import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { REPORT_REASONS, fetchBlocked, reportUser, unblockUser, type BlockedPerson } from '../api'
import { formatDate } from '../utils'
import SkillAvatar from './SkillAvatar'

/**
 * Reporting a member to the staff (product owner, 2026-11-22): a reason, a few words if wanted, and whether to
 * block them too. From a message, that message goes with the report as it is now.
 */
export function ReportSheet({
  person,
  messageId,
  onClose,
  onDone,
}: {
  person: { id: string; name: string }
  messageId?: string
  onClose: () => void
  /** Sent; `blocked` when they were blocked in the same step. */
  onDone: (blocked: boolean) => void
}) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [block, setBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function send() {
    setBusy(true)
    setError('')
    try {
      await reportUser({ userId: person.id, reason, details, messageId, block })
      setSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'گزارش فرستاده نشد')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={() => !busy && (sent ? onDone(block) : onClose())} />
      <div className="sheet safety-sheet" role="dialog" aria-modal aria-label={`گزارش ${person.name}`}>
        {sent ? (
          <>
            <h2>گزارش فرستاده شد</h2>
            <p>
              ممنون. کافه گزارشت را بررسی می‌کند؛ {person.name} نمی‌فهمد چه کسی گزارش داده است.
              {block ? ` ${person.name} هم مسدود شد.` : ''}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => onDone(block)}>
              باشه
            </button>
          </>
        ) : (
          <>
            <h2>گزارش {person.name}</h2>
            <p>{messageId ? 'این پیام همراه گزارش برای کافه فرستاده می‌شود.' : 'چه مشکلی پیش آمده؟'}</p>
            <div className="safety-reasons" role="radiogroup" aria-label="دلیل گزارش">
              {REPORT_REASONS.map((r) => (
                <label key={r.key} className={reason === r.key ? 'active' : ''}>
                  <input type="radio" name="report-reason" checked={reason === r.key} onChange={() => setReason(r.key)} />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
            <textarea
              className="skill-input"
              rows={3}
              maxLength={1000}
              placeholder={reason === 'other' ? 'کمی توضیح بده چه اتفاقی افتاده (لازم)' : 'توضیح بیشتر (اختیاری)'}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
            <label className="safety-block-too">
              <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />
              <span>{person.name} را مسدود هم بکن</span>
            </label>
            {error && <p className="error-text">{error}</p>}
            <button type="button" className="btn btn-danger" disabled={busy || !reason} onClick={send}>
              {busy ? '…' : 'فرستادن گزارش'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              انصراف
            </button>
          </>
        )}
      </div>
    </>,
    document.body,
  )
}

/** Asking before a block, with what it does. */
export function BlockSheet({
  person,
  busy,
  onConfirm,
  onClose,
}: {
  person: { name: string }
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={() => !busy && onClose()} />
      <div className="sheet safety-sheet" role="dialog" aria-modal aria-label={`مسدود کردن ${person.name}`}>
        <h2>{person.name} مسدود شود؟</h2>
        <p>
          دیگر گفتگو، مهارت‌ها و پروژه‌های هم را نمی‌بینید و نمی‌تواند به تو پیام یا درخواست بدهد. چیزی پاک نمی‌شود و
          هر وقت بخواهی از «پروفایل › کاربران مسدود» رفع مسدودی می‌کنی.
        </p>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={onConfirm}>
          {busy ? '…' : 'بله، مسدود کن'}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
          انصراف
        </button>
      </div>
    </>,
    document.body,
  )
}

/** Settings › the people I blocked, each with "رفع مسدودی". */
export function BlockedSheet({ onClose }: { onClose: () => void }) {
  const [people, setPeople] = useState<BlockedPerson[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchBlocked().then(
      (r) => setPeople(r.blocked),
      (e) => setError(e instanceof Error ? e.message : 'بارگذاری نشد'),
    )
  }, [])

  async function unblock(person: BlockedPerson) {
    setBusy(person.id)
    setError('')
    try {
      setPeople((await unblockUser(person.id)).blocked)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
    } finally {
      setBusy(null)
    }
  }

  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet safety-sheet" role="dialog" aria-modal aria-label="کاربران مسدود">
        <h2>کاربران مسدود</h2>
        {error && <p className="error-text">{error}</p>}
        {!people ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : people.length === 0 ? (
          <p className="empty">کسی را مسدود نکرده‌ای.</p>
        ) : (
          <ul className="blocked-list">
            {people.map((person) => (
              <li key={person.id}>
                <SkillAvatar avatar={person.avatar} size="sm" />
                <div>
                  <strong>{person.name}</strong>
                  <span>از {formatDate(person.at)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy === person.id}
                  onClick={() => unblock(person)}
                >
                  {busy === person.id ? '…' : 'رفع مسدودی'}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          بستن
        </button>
      </div>
    </>,
    document.body,
  )
}
