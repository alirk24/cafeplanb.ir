import { useMemo, useState } from 'react'
import { createProject, inviteToProject, requestJoinProject, respondJoinRequest, respondProjectInvite } from '../api'
import PersianDateTimeField from './PersianDateTimeField'
import type { IncomingJoinRequestView, Project, ProjectInviteView, Skill, SkillProfile } from '../types'
import { formatDate, formatTime } from '../utils'

const INVITE_STATUS: Record<string, string> = {
  pending: 'در انتظار',
  accepted: 'پذیرفته',
  declined: 'رد شده',
}

export type ProjectsTab = 'open' | 'mine' | 'invites' | 'joined'

function MeetingMeta({ meetAt }: { meetAt?: string | null }) {
  if (!meetAt) return null
  return (
    <div className="meeting-reserve">
      <span>روز ملاقات: {formatDate(meetAt)}</span>
    </div>
  )
}

type Props = {
  profiles: SkillProfile[]
  skills: Skill[]
  mine: Project[]
  invited: ProjectInviteView[]
  incomingRequests: IncomingJoinRequestView[]
  joined: Project[]
  open: Project[]
  currentUserId: string
  tab: ProjectsTab
  onTabChange: (tab: ProjectsTab) => void
  onRefresh: () => Promise<void>
}

export default function ProjectsPanel({
  profiles,
  skills,
  mine,
  invited,
  incomingRequests,
  joined,
  open,
  currentUserId,
  tab,
  onTabChange,
  onRefresh,
}: Props) {
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [needed, setNeeded] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')

  const [inviteProjectId, setInviteProjectId] = useState<string | null>(null)
  const [inviteProfileId, setInviteProfileId] = useState('')
  const [inviteMessage, setInviteMessage] = useState('')
  const [inviteMeetAt, setInviteMeetAt] = useState('')

  const [joinProjectId, setJoinProjectId] = useState<string | null>(null)
  const [joinMessage, setJoinMessage] = useState('')

  const inviteTargets = useMemo(
    () => profiles.filter((p) => p.userId && p.userId !== currentUserId),
    [profiles, currentUserId],
  )

  async function submitProject() {
    setBusy(true)
    setError('')
    setOk('')
    try {
      await createProject({
        title: title.trim(),
        description: description.trim(),
        neededSkills: needed,
      })
      setTitle('')
      setDescription('')
      setNeeded([])
      setShowForm(false)
      setOk('پروژه ساخته شد')
      onTabChange('mine')
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ساخت پروژه ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function submitInvite() {
    if (!inviteProjectId || !inviteProfileId || !inviteMeetAt) return
    setBusy(true)
    setError('')
    setOk('')
    try {
      await inviteToProject(inviteProjectId, {
        toProfileId: inviteProfileId,
        message: inviteMessage.trim(),
        meetAt: inviteMeetAt,
      })
      setInviteMessage('')
      setInviteProfileId('')
      setInviteMeetAt('')
      setInviteProjectId(null)
      setOk('دعوت ارسال شد')
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ارسال دعوت ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function submitJoinRequest() {
    if (!joinProjectId) return
    setBusy(true)
    setError('')
    setOk('')
    try {
      await requestJoinProject(joinProjectId, {
        message: joinMessage.trim(),
      })
      setJoinMessage('')
      setJoinProjectId(null)
      setOk('درخواست همکاری ارسال شد')
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ارسال درخواست ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function respond(projectId: string, inviteId: string, status: 'accepted' | 'declined') {
    setBusy(true)
    setError('')
    try {
      await respondProjectInvite(projectId, inviteId, status)
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'پاسخ به دعوت ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function respondRequest(projectId: string, requestId: string, status: 'accepted' | 'declined') {
    setBusy(true)
    setError('')
    try {
      await respondJoinRequest(projectId, requestId, status)
      setOk(status === 'accepted' ? 'درخواست پذیرفته شد' : 'درخواست رد شد')
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'پاسخ به درخواست ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  function toggleSkill(name: string) {
    setNeeded((prev) => (prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]))
  }

  return (
    <section className="projects-panel">
      {error && <p className="error-text">{error}</p>}
      {ok && <p className="compose-feedback">{ok}</p>}

      {tab === 'open' &&
        (open.length === 0 ? (
          <p className="empty proposal-empty">فعلاً پروژه باز دیگری نیست.</p>
        ) : (
          <div className="proposal-list">
            {open.map((project) => {
              const myReq = project.myJoinRequest
              const composing = joinProjectId === project.id
              return (
                <article key={project.id} className="project-card">
                  <header>
                    <div>
                      <h3>{project.title}</h3>
                      <div className="proposal-meta">
                        {formatDate(project.createdAt)} {formatTime(project.createdAt)} · {project.members.length} عضو
                      </div>
                    </div>
                  </header>
                  <p className="proposal-message">{project.description}</p>
                  {project.neededSkills.length > 0 && (
                    <div className="project-tags">
                      {project.neededSkills.map((s) => (
                        <span key={s}>{s}</span>
                      ))}
                    </div>
                  )}

                  {myReq ? (
                    <div style={{ marginTop: '0.65rem' }}>
                      <div className="proposal-actions">
                        <button type="button" className="btn btn-navy btn-sm" disabled>
                          {INVITE_STATUS[myReq.status] || myReq.status}
                        </button>
                      </div>
                    </div>
                  ) : composing ? (
                    <div className="project-invite-form">
                      <textarea
                        className="skill-input collab-textarea"
                        placeholder="متن درخواست همکاری…"
                        value={joinMessage}
                        onChange={(e) => setJoinMessage(e.target.value)}
                        rows={3}
                        maxLength={400}
                      />
                      <div className="proposal-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy || joinMessage.trim().length < 5}
                          onClick={submitJoinRequest}
                        >
                          {busy ? '…' : 'ارسال درخواست'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => {
                            setJoinProjectId(null)
                            setJoinMessage('')
                          }}
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ marginTop: '0.65rem' }}
                      onClick={() => {
                        setJoinProjectId(project.id)
                        setJoinMessage('')
                        setOk('')
                        setError('')
                      }}
                    >
                      درخواست همکاری
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        ))}

      {tab === 'mine' && (
        <>
          {!showForm ? (
            <button type="button" className="btn btn-navy btn-sm" onClick={() => setShowForm(true)}>
              تعریف پروژه جدید
            </button>
          ) : (
            <div className="project-form">
              <input
                className="skill-input"
                placeholder="عنوان پروژه"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
              />
              <textarea
                className="skill-input collab-textarea"
                placeholder="توضیح پروژه و نوع همکاری…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={800}
                rows={4}
              />
              <p className="skill-label">مهارت‌های مورد نیاز</p>
              <div className="skill-cats">
                {skills.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`cat-btn${needed.includes(s.name) ? ' active' : ''}`}
                    onClick={() => toggleSkill(s.name)}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
              <div className="proposal-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || title.trim().length < 3 || description.trim().length < 10}
                  onClick={submitProject}
                >
                  {busy ? '…' : 'ثبت پروژه'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => setShowForm(false)}
                >
                  انصراف
                </button>
              </div>
            </div>
          )}

          {mine.length === 0 ? (
            <p className="empty proposal-empty">هنوز پروژه‌ای نساختی.</p>
          ) : (
            <div className="proposal-list" style={{ marginTop: '0.85rem' }}>
              {mine.map((project) => {
                const pendingRequests = (project.joinRequests || []).filter((r) => r.status === 'pending')
                return (
                  <article key={project.id} className="project-card">
                    <header>
                      <div>
                        <h3>{project.title}</h3>
                        <div className="proposal-meta">
                          {formatDate(project.createdAt)} {formatTime(project.createdAt)} · {project.members.length} عضو
                          {project.approved === false ? ' · در انتظار تایید ادمین' : ''}
                        </div>
                      </div>
                    </header>
                    {project.approved === false && (
                      <p className="error-text">تا تایید ادمین، دعوت به این پروژه ممکن نیست.</p>
                    )}
                    <p className="proposal-message">{project.description}</p>
                    {project.neededSkills.length > 0 && (
                      <div className="project-tags">
                        {project.neededSkills.map((s) => (
                          <span key={s}>{s}</span>
                        ))}
                      </div>
                    )}
                    {/* Who joined is not shown, only how many: nothing about a member is shown to others. */}
                    <p className="muted-line">
                      {project.members.filter((m) => m.role !== 'owner').length > 0
                        ? `${project.members.filter((m) => m.role !== 'owner').length.toLocaleString('fa-IR')} نفر همکاری را قبول کرده‌اند`
                        : 'هنوز کسی قبول نکرده.'}
                    </p>

                    {pendingRequests.length > 0 && (
                      <div className="project-join-requests">
                        <p className="skill-label">درخواست‌های همکاری</p>
                        {pendingRequests.map((req) => (
                          <article key={req.id} className="proposal-card status-pending">
                            <header>
                              <div>
                                <strong>{req.fromSkillName ? `یک ${req.fromSkillName}` : 'درخواست همکاری'}</strong>
                                <div className="proposal-meta">
                                  {formatDate(req.createdAt)} {formatTime(req.createdAt)}
                                </div>
                              </div>
                            </header>
                            <p className="proposal-message">{req.message}</p>
                            <div className="proposal-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => respondRequest(project.id, req.id, 'accepted')}
                              >
                                قبول
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={busy}
                                onClick={() => respondRequest(project.id, req.id, 'declined')}
                              >
                                رد
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}

                    {(project.invites || []).length > 0 && (
                      <div className="project-invites-mini">
                        {project.invites.slice(0, 5).map((inv) => (
                          <div key={inv.id} className="proposal-meta">
                            دعوت{inv.toSkillName ? ` از یک ${inv.toSkillName}` : ''}
                            {inv.meetAt ? ` · ${formatDate(inv.meetAt)}` : ''} —{' '}
                            {INVITE_STATUS[inv.status] || inv.status}
                          </div>
                        ))}
                      </div>
                    )}

                    {inviteProjectId === project.id ? (
                      <div className="project-invite-form">
                        <select
                          className="skill-input"
                          value={inviteProfileId}
                          onChange={(e) => setInviteProfileId(e.target.value)}
                        >
                          <option value="">انتخاب فرد برای دعوت</option>
                          {inviteTargets.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {p.skillName}
                            </option>
                          ))}
                        </select>
                        <textarea
                          className="skill-input collab-textarea"
                          placeholder="پیام دعوت (اختیاری)"
                          value={inviteMessage}
                          onChange={(e) => setInviteMessage(e.target.value)}
                          rows={2}
                          maxLength={400}
                        />
                        <PersianDateTimeField value={inviteMeetAt} onChange={setInviteMeetAt} />
                        <div className="proposal-actions">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy || !inviteProfileId || !inviteMeetAt}
                            onClick={submitInvite}
                          >
                            ارسال دعوت
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setInviteProjectId(null)
                              setInviteProfileId('')
                              setInviteMessage('')
                              setInviteMeetAt('')
                            }}
                          >
                            انصراف
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-navy btn-sm"
                        style={{ marginTop: '0.65rem' }}
                        disabled={project.approved === false}
                        onClick={() => {
                          setInviteProjectId(project.id)
                          setInviteProfileId('')
                          setInviteMessage('')
                          setInviteMeetAt('')
                          setOk('')
                        }}
                      >
                        دعوت به همکاری
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}

      {tab === 'invites' &&
        (invited.length === 0 && incomingRequests.length === 0 ? (
          <p className="empty proposal-empty">دعوت پروژه‌ای نداری.</p>
        ) : (
          <div className="proposal-list">
            {incomingRequests.map(({ project, joinRequest }) => (
              <article key={joinRequest.id} className="proposal-card status-pending">
                <header>
                  <div>
                    <strong>{project.title}</strong>
                    <div className="proposal-meta">
                      {joinRequest.fromSkillName ? `درخواست از یک ${joinRequest.fromSkillName} · ` : ''}
                      {formatDate(joinRequest.createdAt)} {formatTime(joinRequest.createdAt)}
                    </div>
                  </div>
                  <span className="proposal-status">درخواست همکاری</span>
                </header>
                <p className="proposal-message">{joinRequest.message}</p>
                <div className="proposal-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => respondRequest(project.id, joinRequest.id, 'accepted')}
                  >
                    قبول
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => respondRequest(project.id, joinRequest.id, 'declined')}
                  >
                    رد
                  </button>
                </div>
              </article>
            ))}

            {invited.map(({ project, invite }) => (
              <article key={invite.id} className={`proposal-card status-${invite.status}`}>
                <header>
                  <div>
                    <strong>{project.title}</strong>
                    <div className="proposal-meta">
                      {formatDate(invite.createdAt)} {formatTime(invite.createdAt)}
                    </div>
                  </div>
                  <span className="proposal-status">{INVITE_STATUS[invite.status]}</span>
                </header>
                <p className="proposal-message">{project.description}</p>
                <p className="proposal-message">{invite.message}</p>
                <MeetingMeta meetAt={invite.meetAt} />
                {project.neededSkills.length > 0 && (
                  <div className="project-tags">
                    {project.neededSkills.map((s) => (
                      <span key={s}>{s}</span>
                    ))}
                  </div>
                )}
                {invite.status === 'pending' && (
                  <div className="proposal-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => respond(project.id, invite.id, 'accepted')}
                    >
                      قبول همکاری
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => respond(project.id, invite.id, 'declined')}
                    >
                      رد
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        ))}

      {tab === 'joined' &&
        (joined.length === 0 ? (
          <p className="empty proposal-empty">هنوز عضو پروژه‌ای نشدی.</p>
        ) : (
          <div className="proposal-list">
            {joined.map((project) => (
              <article key={project.id} className="project-card">
                <header>
                  <div>
                    <h3>{project.title}</h3>
                    <div className="proposal-meta">{project.members.length.toLocaleString('fa-IR')} عضو</div>
                  </div>
                </header>
                <p className="proposal-message">{project.description}</p>
              </article>
            ))}
          </div>
        ))}
    </section>
  )
}
