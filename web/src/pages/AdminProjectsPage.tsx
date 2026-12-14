import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  adminDeleteProject,
  adminFetchProfiles,
  adminFetchProjects,
  adminInviteToProject,
  adminUpdateProject,
} from '../api'
import type { Project, SkillProfile } from '../types'
import { formatDate, formatTime } from '../utils'
import { useShowMore } from '../usePaging'

export default function AdminProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [profiles, setProfiles] = useState<SkillProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [editId, setEditId] = useState<string | null>(null)
  const [draft, setDraft] = useState({ title: '', description: '', neededSkills: '' })
  const [inviteProjectId, setInviteProjectId] = useState<string | null>(null)
  const [inviteProfileId, setInviteProfileId] = useState('')
  const [inviteMessage, setInviteMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusTab, setStatusTab] = useState<'pending' | 'approved' | 'all'>('pending')
  const [skillFilter, setSkillFilter] = useState('همه')

  const load = useCallback(async () => {
    try {
      const [projectData, profileData] = await Promise.all([
        adminFetchProjects(),
        adminFetchProfiles(),
      ])
      setProjects(projectData.projects)
      setProfiles(profileData.profiles)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function startEdit(p: Project) {
    setEditId(p.id)
    setInviteProjectId(null)
    setDraft({
      title: p.title,
      description: p.description,
      neededSkills: (p.neededSkills || []).join('، '),
    })
  }

  async function saveEdit(id: string) {
    try {
      await adminUpdateProject(id, {
        title: draft.title,
        description: draft.description,
        neededSkills: draft.neededSkills
          .split(/[،,]/)
          .map((s) => s.trim())
          .filter(Boolean),
      })
      setEditId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره ناموفق')
    }
  }

  async function toggleApprove(p: Project) {
    try {
      await adminUpdateProject(p.id, { approved: p.approved === false })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تایید ناموفق')
    }
  }

  async function remove(id: string) {
    if (!confirm('این پروژه و دعوت‌هایش حذف شود؟')) return
    try {
      await adminDeleteProject(id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف ناموفق')
    }
  }

  const inviteTargetsFor = useMemo(() => {
    return (project: Project) =>
      profiles.filter(
        (profile) =>
          profile.userId &&
          profile.userId !== project.ownerId &&
          !(project.members || []).some((m) => m.userId === profile.userId),
      )
  }, [profiles])

  const pendingCount = useMemo(
    () => projects.filter((p) => p.approved === false).length,
    [projects],
  )
  const approvedCount = useMemo(
    () => projects.filter((p) => p.approved !== false).length,
    [projects],
  )

  const skillCategories = useMemo(() => {
    const set = new Set<string>()
    for (const p of projects) {
      for (const s of p.neededSkills || []) set.add(s)
    }
    return ['همه', ...Array.from(set)]
  }, [projects])

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (statusTab === 'pending' && p.approved !== false) return false
      if (statusTab === 'approved' && p.approved === false) return false
      if (skillFilter !== 'همه' && !(p.neededSkills || []).includes(skillFilter)) return false
      return true
    })
  }, [projects, statusTab, skillFilter])

  // The counts and filters above work on every project; the list shows them a page at a time.
  const { shown: shownProjects, hasMore: moreProjects, endRef: endProjects } = useShowMore(
    filteredProjects,
    `${statusTab}:${skillFilter}`,
  )

  async function sendInvite(projectId: string) {
    if (!inviteProfileId) return
    setBusy(true)
    setError('')
    setOk('')
    try {
      await adminInviteToProject(projectId, {
        toProfileId: inviteProfileId,
        message: inviteMessage.trim(),
      })
      setInviteProjectId(null)
      setInviteProfileId('')
      setInviteMessage('')
      setOk('دعوت ارسال شد')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ارسال دعوت ناموفق')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h2 className="admin-section-title">پروژه‌ها</h2>
      {error && <p className="error-text">{error}</p>}
      {ok && <p className="compose-feedback">{ok}</p>}

      <div className="auth-tabs proposal-tabs">
        <button
          type="button"
          className={`cat-btn${statusTab === 'pending' ? ' active' : ''}`}
          onClick={() => setStatusTab('pending')}
        >
          در انتظار تایید ({pendingCount})
        </button>
        <button
          type="button"
          className={`cat-btn${statusTab === 'approved' ? ' active' : ''}`}
          onClick={() => setStatusTab('approved')}
        >
          تایید شده ({approvedCount})
        </button>
        <button
          type="button"
          className={`cat-btn${statusTab === 'all' ? ' active' : ''}`}
          onClick={() => setStatusTab('all')}
        >
          همه ({projects.length})
        </button>
      </div>

      <div className="cats skills-cats" style={{ marginTop: 0 }}>
        {skillCategories.map((c) => (
          <button
            key={c}
            type="button"
            className={`cat-btn${skillFilter === c ? ' active' : ''}`}
            onClick={() => setSkillFilter(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : filteredProjects.length === 0 ? (
        <p className="empty">در این دسته پروژه‌ای نیست.</p>
      ) : (
        <div className="order-list">
          {shownProjects.map((p) => (
            <article key={p.id} className="order-card">
              <header>
                <div>
                  <strong>{p.title}</strong>
                  <div style={{ fontSize: '0.85rem', color: 'var(--navy-muted)' }}>
                    {p.ownerName} · {formatDate(p.createdAt)} {formatTime(p.createdAt)} ·{' '}
                    {(p.invites || []).length} دعوت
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
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    placeholder="عنوان"
                  />
                  <textarea
                    className="skill-input collab-textarea"
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                    rows={3}
                  />
                  <input
                    className="skill-input"
                    value={draft.neededSkills}
                    onChange={(e) => setDraft((d) => ({ ...d, neededSkills: e.target.value }))}
                    placeholder="مهارت‌ها با ویرگول"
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
                  <p style={{ margin: '0.45rem 0', lineHeight: 1.6 }}>{p.description}</p>
                  {(p.neededSkills || []).length > 0 && (
                    <div className="project-tags">
                      {p.neededSkills.map((s) => (
                        <span key={s}>{s}</span>
                      ))}
                    </div>
                  )}

                  {(p.invites || []).length > 0 && (
                    <div className="project-invites-mini">
                      {p.invites.slice(0, 6).map((inv) => (
                        <div key={inv.id}>
                          {inv.toName}
                          {inv.toSkillName ? ` (${inv.toSkillName})` : ''} — {inv.status}
                          {inv.approved === false ? ' · منتظر تایید' : ''}
                        </div>
                      ))}
                    </div>
                  )}

                  {inviteProjectId === p.id && p.approved !== false ? (
                    <div className="admin-edit-grid" style={{ marginTop: '0.75rem' }}>
                      <select
                        className="skill-input"
                        value={inviteProfileId}
                        onChange={(e) => setInviteProfileId(e.target.value)}
                      >
                        <option value="">انتخاب فرد برای دعوت</option>
                        {inviteTargetsFor(p).map((profile) => (
                          <option key={profile.id} value={profile.id}>
                            {profile.name} — {profile.skillName}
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
                      <div className="order-actions">
                        <button
                          className="btn btn-primary btn-sm"
                          type="button"
                          disabled={busy || !inviteProfileId}
                          onClick={() => sendInvite(p.id)}
                        >
                          {busy ? '…' : 'ارسال دعوت'}
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setInviteProjectId(null)
                            setInviteProfileId('')
                            setInviteMessage('')
                          }}
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="order-actions">
                      <button className="btn btn-primary btn-sm" type="button" onClick={() => toggleApprove(p)}>
                        {p.approved === false ? 'تایید' : 'لغو تایید'}
                      </button>
                      {p.approved !== false && (
                        <button
                          className="btn btn-navy btn-sm"
                          type="button"
                          onClick={() => {
                            setEditId(null)
                            setInviteProjectId(p.id)
                            setInviteProfileId('')
                            setInviteMessage('')
                            setOk('')
                          }}
                        >
                          دعوت
                        </button>
                      )}
                      <button className="btn btn-ghost btn-sm" type="button" onClick={() => startEdit(p)}>
                        ویرایش
                      </button>
                      <button className="btn btn-ghost btn-sm" type="button" onClick={() => remove(p.id)}>
                        حذف
                      </button>
                    </div>
                  )}
                </>
              )}
            </article>
          ))}
          {moreProjects && <div ref={endProjects} className="list-end" aria-hidden />}
        </div>
      )}
    </div>
  )
}
