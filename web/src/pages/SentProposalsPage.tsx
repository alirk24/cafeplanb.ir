import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useFeatures } from '../useFeatures'
import {
  clearUserToken,
  deleteProposal,
  fetchMe,
  fetchProfiles,
  fetchProjects,
  fetchProposals,
  getUserToken,
  logoutUser,
  updateProposalMessage,
} from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import { BackButton } from '../components/RoundButton'
import SkillAvatar from '../components/SkillAvatar'
import type { CollabProposal, SkillProfile, User } from '../types'

const PROPOSAL_STATUS: Record<CollabProposal['status'], string> = {
  new: 'ارسال‌شده',
  read: 'دیده‌شده',
  accepted: 'پذیرفته',
  declined: 'رد شده',
}

export default function SentProposalsPage() {
  const { skillsProjects } = useFeatures()
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [sent, setSent] = useState<CollabProposal[]>([])
  const [profiles, setProfiles] = useState<SkillProfile[]>([])
  const [inviteCount, setInviteCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [props, p, projects] = await Promise.all([
        fetchProposals(),
        fetchProfiles(),
        fetchProjects(),
      ])
      setSent(props.sent)
      setProfiles(p.profiles)
      setInviteCount(
        projects.invited.filter(
          (i) => i.invite.status === 'pending' && i.invite.approved !== false,
        ).length,
      )
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری پیشنهادها ناموفق بود')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const token = getUserToken()
    if (!token) {
      setAuthChecking(false)
      return
    }
    fetchMe()
      .then((data) => setUser(data.user))
      .catch(() => clearUserToken())
      .finally(() => setAuthChecking(false))
  }, [])

  useEffect(() => {
    if (!user) return
    load()
  }, [user, load])

  async function handleLogout() {
    await logoutUser()
    setUser(null)
  }

  async function saveEdit(id: string) {
    setBusyId(id)
    setMsg('')
    setError('')
    try {
      await updateProposalMessage(id, editText.trim())
      setEditingId(null)
      setEditText('')
      setMsg('پیشنهاد ویرایش شد')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ویرایش ناموفق بود')
    } finally {
      setBusyId('')
    }
  }

  async function remove(id: string) {
    if (!confirm('این پیشنهاد حذف شود؟')) return
    setBusyId(id)
    setMsg('')
    try {
      await deleteProposal(id)
      setMsg('پیشنهاد حذف شد')
      if (editingId === id) {
        setEditingId(null)
        setEditText('')
      }
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف ناموفق بود')
    } finally {
      setBusyId('')
    }
  }

  if (authChecking) {
    return (
      <div className="skills-page">
        <div className="app-shell">
          <p className="empty">در حال بررسی ورود…</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/skills" replace />
  }
  if (!skillsProjects) return <Navigate to="/fun" replace />

  return (
    <div className="skills-page has-appbar">
      <CommunityAppBar
        user={user}
        onLogout={handleLogout}
        onUserChange={setUser}
        inviteCount={inviteCount}
      />
      <div className="app-shell">
        <div className="skills-top">
          <BackButton label="بازگشت به مهارت‌ها" to="/skills" />
          <h1>پیشنهادهای ارسال‌شده</h1>
          <p>افرادی که بهشون پیشنهاد همکاری دادی.</p>
        </div>

        {error && <p className="error-text">{error}</p>}
        {msg && <p className="compose-feedback">{msg}</p>}

        {loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : sent.length === 0 ? (
          <div className="skill-empty" role="status">
            <p>هنوز پیشنهادی ارسال نکرده‌ای.</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/skills')}>
              برو به مهارت‌ها
            </button>
          </div>
        ) : (
          <div className="proposal-list">
            {sent.map((item) => {
              const target = profiles.find((p) => p.id === item.toProfileId)
              const canEdit = item.status !== 'accepted' && item.status !== 'declined'
              const isEditing = editingId === item.id
              return (
                <article key={item.id} className={`proposal-card status-${item.status}`}>
                  <header>
                    <div className="profile-identity">
                      <SkillAvatar avatar={target?.avatar || null} size="sm" />
                      <div>
                        <strong>{item.toName}</strong>
                        <div className="proposal-meta">
                          {item.toSkillName || target?.skillName || 'مهارت'}
                          {' · '}
                          {PROPOSAL_STATUS[item.status]}
                        </div>
                      </div>
                    </div>
                  </header>

                  {isEditing ? (
                    <>
                      <textarea
                        className="skill-input collab-textarea"
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        maxLength={500}
                        rows={3}
                      />
                      <div className="proposal-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === item.id || editText.trim().length < 5}
                          onClick={() => saveEdit(item.id)}
                        >
                          {busyId === item.id ? '…' : 'ذخیره'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === item.id}
                          onClick={() => {
                            setEditingId(null)
                            setEditText('')
                          }}
                        >
                          انصراف
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="proposal-message">{item.message}</p>
                      <div className="proposal-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setEditingId(item.id)
                              setEditText(item.message)
                            }}
                          >
                            ویرایش
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === item.id}
                          onClick={() => remove(item.id)}
                        >
                          حذف
                        </button>
                      </div>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
