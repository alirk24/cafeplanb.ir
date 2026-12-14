import { useEffect, useRef, useState } from 'react'
import { fetchMissions, submitMission, type MemberMission } from '../api'
import { MediaRejected, prepareMedia } from '../chatMedia'

const count = (n: number) => n.toLocaleString('fa-IR')

/**
 * The profile's missions tab (product owner, 2026-11-24): the missions the café set, each with where the member
 * stands. "انجام دادم" picks a screenshot that shows it done (shrunk on the device, as chat photos are) and sends
 * it; the café looks at it in the panel and approves it (the member gets the mission's XP) or rejects it (with a
 * reason, and the member may send another).
 */
export default function MissionsTab() {
  const [missions, setMissions] = useState<MemberMission[] | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  // The mission the file picker was opened for.
  const forMission = useRef<string | null>(null)

  useEffect(() => {
    let live = true
    fetchMissions().then(
      (r) => live && setMissions(r.missions),
      (e) => live && setError(e instanceof Error ? e.message : 'ماموریت‌ها خوانده نشد'),
    )
    return () => {
      live = false
    }
  }, [])

  function choose(missionId: string) {
    forMission.current = missionId
    setError('')
    picker.current?.click()
  }

  async function send(file: File | undefined) {
    const missionId = forMission.current
    if (!file || !missionId) return
    setSending(missionId)
    try {
      const { blob } = await prepareMedia(file)
      if (!blob.type.startsWith('image/')) throw new MediaRejected('فقط عکس (اسکرین‌شات) می‌شود فرستاد')
      setMissions((await submitMission(missionId, blob)).missions)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فرستادن تصویر ناموفق بود')
    } finally {
      setSending(null)
      if (picker.current) picker.current.value = ''
    }
  }

  if (!missions) return error ? <p className="error-text">{error}</p> : <p className="empty">در حال بارگذاری…</p>

  return (
    <section className="missions">
      {/* One hidden picker for every card: images only (a screenshot). */}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => send(e.target.files?.[0])}
      />
      {error && <p className="error-text">{error}</p>}
      {missions.length === 0 ? (
        <p className="empty">فعلاً ماموریتی نیست؛ ماموریت‌های تازه همین‌جا می‌آیند.</p>
      ) : (
        missions.map((m) => {
          const status = m.mine?.status
          const busy = sending === m.id
          return (
            <article key={m.id} className={`mission-card${status ? ` ${status}` : ''}`}>
              <header>
                <strong>{m.title}</strong>
                {status === 'pending' && <span className="badge preparing">در حال بررسی</span>}
                {status === 'approved' && <span className="badge done">انجام شد</span>}
                {status === 'rejected' && <span className="badge cancelled">رد شد</span>}
              </header>
              {m.description && <p className="mission-text">{m.description}</p>}
              {status === 'approved' && (
                <p className="mission-note">
                  کافه تأیید کرد{m.mine?.xpGiven ? ` · ${count(m.mine.xpGiven)}+ XP` : ''}
                </p>
              )}
              {status === 'pending' && <p className="mission-note">تصویرت رسید؛ بعد از بررسی کافه نتیجه همین‌جا می‌آید.</p>}
              {status === 'rejected' && (
                <p className="mission-note rejected">
                  {m.mine?.reason ? `دلیل: ${m.mine.reason}` : 'تصویر تأیید نشد.'} می‌توانی دوباره بفرستی.
                </p>
              )}
              {(!status || status === 'rejected') && (
                <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(sending)} onClick={() => choose(m.id)}>
                  {busy ? 'در حال فرستادن…' : status === 'rejected' ? 'فرستادن دوباره' : 'انجام دادم · فرستادن اسکرین‌شات'}
                </button>
              )}
            </article>
          )
        })
      )}
    </section>
  )
}
