import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  adminCreateMission,
  adminDeleteMission,
  adminFetchMissions,
  adminFetchSubmissions,
  adminReviewSubmission,
  adminSubmissionPhotoUrl,
  adminUpdateMission,
  type MissionSubmission,
  type StaffMission,
} from '../api'
import { formatDate, formatTime } from '../utils'

const count = (n: number) => n.toLocaleString('fa-IR')
const when = (iso: string) => `${formatDate(iso)} ${formatTime(iso)}`
const STATUS: Record<MissionSubmission['status'], [string, string]> = {
  pending: ['در انتظار بررسی', 'preparing'],
  approved: ['تأیید شد', 'done'],
  rejected: ['رد شد', 'cancelled'],
}

/**
 * The staff's missions page (product owner, 2026-11-24). "ارسال‌ها": what members sent, those waiting first, each
 * with its screenshot, to approve (the member gets the mission activity's XP, set on the امتیازها page) or reject
 * (with a reason the member sees). "ماموریت‌ها": add a mission, change its text, turn it off or on, or delete one
 * nobody has sent anything for.
 */
export default function AdminMissionsPage() {
  const [tab, setTab] = useState<'submissions' | 'missions'>('submissions')
  const [missions, setMissions] = useState<StaffMission[] | null>(null)
  const [points, setPoints] = useState(0)
  const [submissions, setSubmissions] = useState<MissionSubmission[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(
    () =>
      Promise.all([adminFetchMissions(), adminFetchSubmissions()]).then(
        ([m, s]) => {
          setMissions(m.missions)
          setPoints(m.points)
          setSubmissions(s.submissions)
          setError('')
        },
        (e) => setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود'),
      ),
    [],
  )

  useEffect(() => {
    const first = window.setTimeout(load, 0)
    return () => window.clearTimeout(first)
  }, [load])

  async function run(key: string, work: () => Promise<unknown>, done: string) {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      await work()
      setNotice(done)
      await load()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
      return false
    } finally {
      setBusy('')
    }
  }

  const waiting = (submissions || []).filter((s) => s.status === 'pending').length

  return (
    <div className="campaigns-page missions-admin">
      <div className="cats admin-menu-cats" role="tablist">
        <button type="button" className={`cat-btn${tab === 'submissions' ? ' active' : ''}`} onClick={() => setTab('submissions')}>
          ارسال‌ها{waiting ? ` (${count(waiting)})` : ''}
        </button>
        <button type="button" className={`cat-btn${tab === 'missions' ? ' active' : ''}`} onClick={() => setTab('missions')}>
          ماموریت‌ها
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {notice && <p className="compose-feedback">{notice}</p>}

      {tab === 'submissions' ? (
        !submissions ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : submissions.length === 0 ? (
          <p className="empty">هنوز کسی تصویری نفرستاده.</p>
        ) : (
          <div className="mission-subs">
            {points === 0 && waiting > 0 && (
              <p className="mission-points-hint">امتیاز «انجام ماموریت» فعلاً ۰ است؛ از بخش «امتیازها» تعیینش کنید.</p>
            )}
            {submissions.map((s) => (
              <SubmissionCard
                key={s.id}
                submission={s}
                busy={busy === s.id}
                disabled={Boolean(busy)}
                onReview={(decision, reason) =>
                  run(s.id, () => adminReviewSubmission(s.id, decision, reason), decision === 'approve' ? 'تأیید شد' : 'رد شد')
                }
              />
            ))}
          </div>
        )
      ) : (
        <>
          <NewMissionForm
            busy={busy === 'new'}
            onSubmit={(input) => run('new', () => adminCreateMission(input), `ماموریت «${input.title}» اضافه شد`)}
          />
          {!missions ? (
            <p className="empty">در حال بارگذاری…</p>
          ) : missions.length === 0 ? (
            <p className="empty">هنوز ماموریتی نیست.</p>
          ) : (
            <div className="mission-list">
              {missions.map((m) => (
                <article key={m.id} className={`campaign-card mission-admin-card${m.active ? '' : ' off'}`}>
                  <header>
                    <strong>{m.title}</strong>
                    <span className={`inventory-badge${m.active ? '' : ' muted'}`}>{m.active ? 'فعال' : 'غیرفعال'}</span>
                  </header>
                  {m.description && <p>{m.description}</p>}
                  <p className="mission-counts">
                    {/* A comma, not "·", between the counts: in this font "·" beside "۰" reads as another zero. */}
                    {count(m.pending)} در انتظار، {count(m.approved)} تأییدشده
                  </p>
                  <div className="mission-admin-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        run(m.id, () => adminUpdateMission(m.id, { active: !m.active }), m.active ? 'غیرفعال شد' : 'فعال شد')
                      }
                    >
                      {m.active ? 'غیرفعال کردن' : 'فعال کردن'}
                    </button>
                    {m.pending + m.approved === 0 && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        disabled={Boolean(busy)}
                        onClick={() => run(m.id, () => adminDeleteMission(m.id), 'حذف شد')}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function NewMissionForm({ busy, onSubmit }: { busy: boolean; onSubmit: (input: { title: string; description: string }) => Promise<boolean> }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await onSubmit({ title: title.trim(), description: description.trim() })) {
      setTitle('')
      setDescription('')
    }
  }

  return (
    <form className="campaign-card mission-new" onSubmit={submit}>
      <strong>ماموریت جدید</strong>
      <input
        className="skill-input"
        placeholder="عنوان (مثلاً: از کافه استوری بگذار)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={80}
        required
      />
      <textarea
        placeholder="توضیح: چه کاری و چه تصویری باید فرستاده شود (اختیاری)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={600}
      />
      <button className="btn btn-primary btn-sm" type="submit" disabled={busy || title.trim().length < 2}>
        {busy ? '…' : 'افزودن ماموریت'}
      </button>
    </form>
  )
}

/** One submission: who, which mission, when, its screenshot (opened large on tap), and the decision. */
function SubmissionCard({
  submission: s,
  busy,
  disabled,
  onReview,
}: {
  submission: MissionSubmission
  busy: boolean
  disabled: boolean
  onReview: (decision: 'approve' | 'reject', reason: string) => Promise<boolean>
}) {
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [large, setLarge] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  useEffect(() => {
    let url: string | null = null
    let live = true
    adminSubmissionPhotoUrl(s.id).then(
      (u) => {
        url = u
        if (live) setPhoto(u)
        else URL.revokeObjectURL(u)
      },
      () => live && setPhotoFailed(true),
    )
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [s.id])

  const [label, badge] = STATUS[s.status]
  return (
    <article className={`campaign-card mission-sub ${s.status}`}>
      <button
        type="button"
        className="mission-sub-photo"
        onClick={() => photo && setLarge(true)}
        disabled={!photo}
        aria-label={`تصویر ${s.memberName} برای ${s.missionTitle}`}
      >
        {photo ? <img src={photo} alt="" /> : <span>{photoFailed ? 'تصویر نیست' : '…'}</span>}
      </button>
      <div className="mission-sub-body">
        <header>
          <strong>{s.memberName}</strong>
          <span className={`badge ${badge}`}>{label}</span>
        </header>
        <p>
          {s.missionTitle} · {when(s.createdAt)}
        </p>
        {s.memberContact && (
          <p>
            <bdi dir="ltr">{s.memberContact}</bdi>
          </p>
        )}
        {s.status === 'approved' && <p>{s.reviewedBy ? `${s.reviewedBy} · ` : ''}+{count(s.xpGiven ?? 0)} XP</p>}
        {s.status === 'rejected' && (
          <p>
            {s.reviewedBy ? `${s.reviewedBy} · ` : ''}
            {s.reason || 'بدون دلیل'}
          </p>
        )}
        {s.status === 'pending' &&
          (rejecting ? (
            <div className="mission-reject">
              <input
                className="skill-input"
                placeholder="دلیل (اختیاری؛ به عضو نشان داده می‌شود)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
              />
              <div className="mission-admin-actions">
                <button type="button" className="btn btn-danger btn-sm" disabled={disabled} onClick={() => onReview('reject', reason.trim())}>
                  {busy ? '…' : 'رد کردن'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={() => setRejecting(false)}>
                  انصراف
                </button>
              </div>
            </div>
          ) : (
            <div className="mission-admin-actions">
              <button type="button" className="btn btn-primary btn-sm" disabled={disabled} onClick={() => onReview('approve', '')}>
                {busy ? '…' : 'تأیید'}
              </button>
              <button type="button" className="btn btn-danger-ghost btn-sm" disabled={disabled} onClick={() => setRejecting(true)}>
                رد
              </button>
            </div>
          ))}
      </div>
      {large &&
        photo &&
        createPortal(
          <div className="mission-photo-view" role="dialog" aria-modal aria-label="تصویر ارسالی" onClick={() => setLarge(false)}>
            <img src={photo} alt={`تصویر ${s.memberName}`} />
          </div>,
          document.body,
        )}
    </article>
  )
}
