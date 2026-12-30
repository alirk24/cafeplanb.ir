import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useFeatures } from '../useFeatures'
import {
  clearUserToken,
  deleteProposal,
  fetchMe,
  fetchProfiles,
  fetchProjects,
  fetchProposals,
  fetchSkills,
  getUserToken,
  keptAnswer,
  loginUser,
  logoutUser,
  registerUser,
  requestAccountCode,
  resendAuthCode,
  verifyAuthCode,
  type AuthChallenge,
  sendProposal,
  setUserToken,
  updateProposalMessage,
} from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import ProjectsPanel, { type ProjectsTab } from '../components/ProjectsPanel'
import { BackButton } from '../components/RoundButton'
import SkillAvatar from '../components/SkillAvatar'
import type {
  CollabProposal,
  IncomingJoinRequestView,
  Project,
  ProjectInviteView,
  Skill,
  SkillProfile,
  User,
} from '../types'
import {
  buildEmptySkillInviteMessage,
  buildInviteMessagingUrl,
  formatAgo,
} from '../utils'
import { useShowMore } from '../usePaging'
import { latinInput } from '../latinKeys'

const PROPOSAL_STATUS: Record<CollabProposal['status'], string> = {
  new: 'ارسال‌شده',
  read: 'دیده‌شده',
  accepted: 'پذیرفته',
  declined: 'رد شده',
}

export default function SkillsPage() {
  // Off in the admin panel: this page still signs members in, then sends them to the games page.
  const { skillsProjects, smsLogin } = useFeatures()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const hubTab = searchParams.get('tab') === 'projects' ? 'projects' : 'skills'
  // What an earlier tab already read is used for the first render, so coming back to this tab shows it at once
  // instead of "loading" again.
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  const [mode, setMode] = useState<'login' | 'register' | 'sms' | 'reset'>('login')
  const [confirmPassword, setConfirmPassword] = useState('')
  const purpose = mode === 'sms' ? 'login' : mode
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [password, setPassword] = useState('')
  // The code of the member who invited them, optional (product owner, 2026-11-24); they get the invite's XP.
  const [inviteCode, setInviteCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [challenge, setChallenge] = useState<AuthChallenge | null>(null)
  const [authCode, setAuthCode] = useState('')
  const [resendIn, setResendIn] = useState(0)
  useEffect(() => {
    if (resendIn <= 0) return
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [resendIn])

  const [profiles, setProfiles] = useState<SkillProfile[]>(
    () => keptAnswer<{ profiles: SkillProfile[] }>('profiles')?.profiles ?? [],
  )
  const [skills, setSkills] = useState<Skill[]>(() => keptAnswer<{ skills: Skill[] }>('skills')?.skills ?? [])
  // The category shown. Arriving with `?skill=<name>` (right after adding that skill on the profile) opens on it.
  const [filter, setFilter] = useState(() => searchParams.get('skill') || 'همه')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [inviteCount, setInviteCount] = useState(0)
  const [mineProjects, setMineProjects] = useState<Project[]>([])
  const [invitedProjects, setInvitedProjects] = useState<ProjectInviteView[]>([])
  const [incomingRequests, setIncomingRequests] = useState<IncomingJoinRequestView[]>([])
  const [joinedProjects, setJoinedProjects] = useState<Project[]>([])
  const [openProjects, setOpenProjects] = useState<Project[]>([])
  const [projectsTab, setProjectsTab] = useState<ProjectsTab>('open')
  const [sentProposals, setSentProposals] = useState<CollabProposal[]>([])
  const [composeFor, setComposeFor] = useState<string | null>(null)
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null)
  const [composeText, setComposeText] = useState('')
  const [composeBusy, setComposeBusy] = useState(false)
  const [composeMsg, setComposeMsg] = useState('')
  // The profile card the message is about. The message is shown inside that card: the list is long, and a
  // message only at the top of the page is off screen for anyone sending from a card further down.
  const [composeMsgFor, setComposeMsgFor] = useState<string | null>(null)


  const loadCommunity = useCallback(async () => {
    // Only a real read shows "loading"; kept answers arrive at once.
    if (!keptAnswer('profiles')) setLoading(true)
    try {
      const [p, s, projects, props] = await Promise.all([
        fetchProfiles(),
        fetchSkills(),
        fetchProjects(),
        fetchProposals(),
      ])
      setProfiles(p.profiles)
      setSkills(s.skills)
      setSentProposals(props.sent)
      setMineProjects(projects.mine)
      setInvitedProjects(projects.invited)
      setIncomingRequests(projects.incomingRequests || [])
      setJoinedProjects(projects.joined)
      setOpenProjects(projects.open || [])
      setInviteCount(
        projects.invited.filter(
          (i) => i.invite.status === 'pending' && i.invite.approved !== false,
        ).length + (projects.incomingRequests || []).length,
      )
      if (p.access?.skillName) {
        setFilter((prev) => (prev === 'همه' || !prev ? p.access.skillName! : prev))
      }
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری مهارت‌ها ناموفق بود')
    } finally {
      setLoading(false)
    }
  }, [])

  function setHubTab(next: 'skills' | 'projects') {
    if (next === 'projects') setSearchParams({ tab: 'projects' })
    else setSearchParams({})
  }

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
    loadCommunity()
  }, [user, loadCommunity])

  const categories = useMemo(() => ['همه', ...skills.map((s) => s.name)], [skills])

  const filtered = useMemo(
    () => (filter === 'همه' ? profiles : profiles.filter((p) => p.skillName === filter)),
    [filter, profiles],
  )
  // Shown a page at a time; the next rows join as the reader nears the end of the list.
  const { shown: shownProfiles, hasMore: moreProfiles, endRef: endProfiles } = useShowMore(filtered, filter)

  function switchMode(next: typeof mode) {
    setMode(next)
    setConfirmPassword('')
    setPassword('')
    setShowPassword(false)
    setAuthError('')
    setChallenge(null)
    setAuthCode('')
  }

  async function submitAuth(e: FormEvent) {
    e.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    try {
      if (mode === 'login') {
        signedIn(await loginUser({ contact: contact.trim(), password }))
        return
      }
      const code = inviteCode.trim()
      const result = mode === 'sms' || mode === 'reset'
        ? await requestAccountCode(contact.trim(), mode)
        : await registerUser({
            name: name.trim(),
            contact: contact.trim(),
            password,
            ...(code ? { inviteCode: code } : {}),
          })
      if ('verify' in result) {
        setChallenge(result.verify)
        setAuthCode('')
        setResendIn(result.verify.resendInSeconds)
        return
      }
      signedIn(result)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'ورود ناموفق بود')
    } finally {
      setAuthBusy(false)
    }
  }

  function signedIn(result: { user: User; token: string }) {
    setUserToken(result.token)
    setUser(result.user)
    setPassword('')
    setConfirmPassword('')
    setAuthCode('')
    setChallenge(null)
    // Every sign-in, new member or returning, lands on the fun page (product owner, 2026-11-22).
    navigate('/fun')
  }

  async function submitAuthCode(e: FormEvent) {
    e.preventDefault()
    if (!challenge) return
    setAuthBusy(true)
    setAuthError('')
    try {
      if (mode === 'reset' && password !== confirmPassword) {
        setAuthError('رمز جدید و تکرار آن یکسان نیستند')
        return
      }
      signedIn(await verifyAuthCode(purpose, challenge.pendingId, authCode, mode === 'reset' ? password : undefined))
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تایید کد ناموفق بود')
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleResend() {
    if (!challenge) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const { verify } = await resendAuthCode(purpose, challenge.pendingId)
      setChallenge(verify)
      setResendIn(verify.resendInSeconds)
      setAuthCode('')
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'فرستادن دوبارهٔ کد ناموفق بود')
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleLogout() {
    await logoutUser()
    setUser(null)
    setProfiles([])
    setSentProposals([])
  }

  const sentByProfileId = useMemo(() => {
    const map = new Map<string, CollabProposal>()
    for (const item of sentProposals) {
      if (!map.has(item.toProfileId)) map.set(item.toProfileId, item)
    }
    return map
  }, [sentProposals])

  async function submitProposal(profileId: string) {
    setComposeMsgFor(profileId)
    setComposeBusy(true)
    setComposeMsg('')
    try {
      const text = composeText.trim()
      if (editingProposalId) {
        await updateProposalMessage(editingProposalId, text)
        setComposeMsg('پیشنهاد ویرایش شد')
      } else {
        try {
          await sendProposal({
            toProfileId: profileId,
            message: text,
          })
          setComposeMsg('پیشنهاد ارسال شد')
        } catch (err) {
          // If one is already open, update that instead of failing silently-looking
          const existing = sentByProfileId.get(profileId)
          const msg = err instanceof Error ? err.message : ''
          if (existing && /قبلاً/.test(msg)) {
            await updateProposalMessage(existing.id, text)
            setComposeMsg('پیشنهاد قبلی به‌روز شد')
          } else {
            throw err
          }
        }
      }
      setComposeText('')
      setComposeFor(null)
      setEditingProposalId(null)
      await loadCommunity()
    } catch (e) {
      setComposeMsg(e instanceof Error ? e.message : 'ارسال ناموفق بود')
    } finally {
      setComposeBusy(false)
    }
  }

  async function removeProposal(id: string) {
    if (!confirm('این پیشنهاد حذف شود؟')) return
    setComposeMsgFor(null)
    setComposeBusy(true)
    setComposeMsg('')
    try {
      await deleteProposal(id)
      setComposeMsg('پیشنهاد حذف شد')
      setComposeFor(null)
      setEditingProposalId(null)
      await loadCommunity()
    } catch (e) {
      setComposeMsg(e instanceof Error ? e.message : 'حذف ناموفق بود')
    } finally {
      setComposeBusy(false)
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
    return (
      <div className="skills-page auth-page">
        {/* The same top row as a chat: the title in the middle, back where the chat has it. */}
        <header className="auth-head">
          <span className="auth-head-spacer" aria-hidden />
          <h1>به پلن بی کلاب خوش آمدید</h1>
          <BackButton label="بازگشت به منو" to="/" />
        </header>
        <div className="app-shell">
          {challenge ? (
            <form className="auth-card" onSubmit={submitAuthCode}>
              {mode === 'reset' ? <p className="auth-code-note">
                اگر حسابی با <span dir="ltr">{challenge.to}</span> ثبت شده باشد، کد بازیابی برایت ارسال می‌شود.
                کد و رمز جدید را وارد کن.
              </p> : <p className="auth-code-note">
                کد {challenge.codeLength.toLocaleString('fa-IR')} رقمی که به{' '}
                <span dir="ltr">{challenge.to}</span> {challenge.channel === 'sms' ? 'پیامک' : 'ایمیل'} شد را
                وارد کن.
              </p>}
              <input
                className="skill-input auth-code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="کد تأیید"
                dir="ltr"
                placeholder={'•'.repeat(challenge.codeLength)}
                value={authCode}
                onChange={(e) => setAuthCode(e.target.value)}
                maxLength={challenge.codeLength + 4}
                autoFocus
                required
              />
              {mode === 'reset' && <>
                <input className="skill-input" type="password" autoComplete="new-password" dir="auto"
                  placeholder="رمز جدید (حداقل ۸ کاراکتر)" aria-label="رمز جدید" minLength={8} maxLength={128}
                  value={password} onChange={latinInput(setPassword)} required />
                <input className="skill-input" type="password" autoComplete="new-password" dir="auto"
                  placeholder="تکرار رمز جدید" aria-label="تکرار رمز جدید" minLength={8} maxLength={128}
                  value={confirmPassword} onChange={latinInput(setConfirmPassword)} required />
              </>}
              {authError && <p className="error-text">{authError}</p>}
              <button className="btn btn-primary" type="submit" disabled={authBusy} style={{ width: '100%' }}>
                {authBusy ? 'لطفاً صبر کنید…' : mode === 'reset' ? 'ذخیره رمز جدید و ورود' : mode === 'sms' ? 'تأیید و ورود' : 'تایید و ساخت حساب'}
              </button>
              <p className="auth-switch">
                {resendIn > 0 ? (
                  <span>کد تازه تا {resendIn.toLocaleString('fa-IR')} ثانیهٔ دیگر</span>
                ) : (
                  <button type="button" disabled={authBusy} onClick={handleResend}>
                    فرستادن دوبارهٔ کد
                  </button>
                )}
              </p>
              <p className="auth-switch">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => switchMode(mode)}
                >
                  {challenge.channel === 'sms' ? 'ویرایش شماره' : 'ویرایش ایمیل'}
                </button>
              </p>
            </form>
          ) : (
            <form className="auth-card" onSubmit={submitAuth}>
              {mode === 'reset' && <p className="auth-code-note">برای بازیابی رمز عبور، شماره موبایل یا ایمیل حساب خود را وارد کن.</p>}
              {smsLogin && (mode === 'login' || mode === 'sms') && (
                <div className="auth-method" role="group" aria-label="روش ورود">
                  <button type="button" disabled={authBusy} aria-pressed={mode === 'login'} onClick={() => switchMode('login')}>
                    ورود با رمز
                  </button>
                  <button type="button" disabled={authBusy} aria-pressed={mode === 'sms'} onClick={() => switchMode('sms')}>
                    ورود با پیامک
                  </button>
                </div>
              )}
              {mode === 'register' && (
                <input
                  className="skill-input"
                  placeholder="نام شما"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  required
                />
              )}
              <input
                className="skill-input"
                placeholder={mode === 'sms' ? 'شماره موبایل' : 'ایمیل یا شماره تماس'}
                type={mode === 'sms' ? 'tel' : 'text'}
                autoComplete={mode === 'sms' ? 'tel' : 'username'}
                dir="auto"
                value={contact}
                onChange={latinInput((value) => {
                  setContact(value)
                  setAuthError('')
                })}
                maxLength={80}
                required
              />
              {(mode === 'login' || mode === 'register') && (
                <div className="password-field">
                  <input
                    className="skill-input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder={mode === 'register' ? 'رمز عبور (حداقل ۴ کاراکتر)' : 'رمز عبور'}
                    value={password}
                    onChange={latinInput(setPassword)}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    minLength={4}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                  >
                    {showPassword ? 'مخفی' : 'نمایش'}
                  </button>
                </div>
              )}
              {mode === 'register' && (
                <input
                  className="skill-input invite-code-input"
                  placeholder="کد دعوت (اختیاری)"
                  value={inviteCode}
                  onChange={latinInput((v) => setInviteCode(v.toUpperCase()))}
                  maxLength={12}
                  dir="ltr"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-label="کد دعوت (اختیاری)"
                />
              )}
              {authError && <p className="error-text">{authError}</p>}
              {mode === 'register' && (
                <p className="auth-legal">
                  با زدن دکمهٔ ثبت‌نام،{' '}
                  <Link to="/privacy" target="_blank" rel="noopener noreferrer">
                    شرایط حریم خصوصی
                  </Link>{' '}
                  را خوانده و می‌پذیرید.
                </p>
              )}
              <button className="btn btn-primary" type="submit" disabled={authBusy} style={{ width: '100%' }}>
                {authBusy ? 'لطفاً صبر کنید…' : mode === 'register' ? 'ثبت‌نام' : mode === 'reset' ? 'ارسال کد بازیابی' : mode === 'sms' ? 'ارسال کد تأیید' : 'ورود'}
              </button>
              {mode === 'login' && <p className="auth-switch">
                <button type="button" disabled={authBusy} onClick={() => switchMode('reset')}>رمز عبورم را فراموش کرده‌ام</button>
              </p>}
              {mode === 'reset' ? <p className="auth-switch">
                <button type="button" disabled={authBusy} onClick={() => switchMode('login')}>بازگشت به ورود</button>
              </p> : <p className="auth-switch">
                {mode === 'register' ? 'حساب داری؟' : 'حساب نداری؟'}{' '}
                <button type="button" disabled={authBusy} onClick={() => switchMode(mode === 'register' ? 'login' : 'register')}>
                  {mode === 'register' ? 'ورود' : 'ثبت‌نام'}
                </button>
              </p>}
              {mode !== 'register' && (
                <p className="auth-privacy-link">
                  <Link to="/privacy">حریم خصوصی</Link>
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    )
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
      <div className="app-shell skills-intro">
        <div className="hub-tabs" role="tablist" aria-label="مهارت و پروژه">
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'skills'}
              className={`hub-tab${hubTab === 'skills' ? ' active' : ''}`}
              onClick={() => setHubTab('skills')}
            >
              مهارت‌ها
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hubTab === 'projects'}
              className={`hub-tab${hubTab === 'projects' ? ' active' : ''}`}
              onClick={() => setHubTab('projects')}
            >
              پروژه‌ها
              {inviteCount > 0 && <span className="hub-tab-count">{inviteCount}</span>}
            </button>
          </div>
      </div>

      {hubTab === 'projects' ? (
        <>
          <div className="cats skills-cats project-cats" role="tablist" aria-label="بخش‌های پروژه">
            <button
              type="button"
              className={`cat-btn${projectsTab === 'open' ? ' active' : ''}`}
              onClick={() => setProjectsTab('open')}
            >
              پروژه‌های دیگران ({openProjects.length})
            </button>
            <button
              type="button"
              className={`cat-btn${projectsTab === 'mine' ? ' active' : ''}`}
              onClick={() => setProjectsTab('mine')}
            >
              پروژه‌های من ({mineProjects.length})
            </button>
            <button
              type="button"
              className={`cat-btn${projectsTab === 'invites' ? ' active' : ''}`}
              onClick={() => setProjectsTab('invites')}
            >
              دعوت‌ها ({invitedProjects.length + incomingRequests.length})
            </button>
            <button
              type="button"
              className={`cat-btn${projectsTab === 'joined' ? ' active' : ''}`}
              onClick={() => setProjectsTab('joined')}
            >
              عضو شده ({joinedProjects.length})
            </button>
          </div>
          <div className="app-shell skills-body">
            {error && <p className="error-text">{error}</p>}
            {loading &&
            mineProjects.length === 0 &&
            invitedProjects.length === 0 &&
            joinedProjects.length === 0 &&
            openProjects.length === 0 ? (
              <p className="empty">در حال بارگذاری…</p>
            ) : (
              <ProjectsPanel
                profiles={profiles}
                skills={skills}
                mine={mineProjects}
                invited={invitedProjects}
                incomingRequests={incomingRequests}
                joined={joinedProjects}
                open={openProjects}
                currentUserId={user!.id}
                tab={projectsTab}
                onTabChange={setProjectsTab}
                onRefresh={loadCommunity}
              />
            )}
          </div>
        </>
      ) : (
        <>
      <div className="cats skills-cats" role="tablist" aria-label="دسته‌بندی مهارت‌ها">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            className={`cat-btn${filter === c ? ' active' : ''}`}
            onClick={() => setFilter(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="app-shell skills-body">
        {error && <p className="error-text">{error}</p>}
        {composeMsg && !composeMsgFor && <p className="compose-feedback">{composeMsg}</p>}

        {loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : filtered.length === 0 ? (
          <div className="skill-empty" key={filter} role="status">
            <div className="skill-empty-visual" aria-hidden="true">
              <div className="skill-empty-ring" />
              <div className="skill-empty-ring delay" />
              <div className="skill-empty-city">
                <svg className="skill-empty-skyline" viewBox="0 0 160 56" fill="none">
                  <path
                    className="skill-empty-ground"
                    d="M0 52h160"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <g className="skill-empty-buildings">
                    <rect x="10" y="28" width="18" height="24" rx="2" fill="currentColor" />
                    <rect x="32" y="16" width="22" height="36" rx="2" fill="currentColor" />
                    <rect x="58" y="24" width="16" height="28" rx="2" fill="currentColor" />
                    <rect x="78" y="10" width="24" height="42" rx="2" fill="currentColor" />
                    <rect x="106" y="20" width="18" height="32" rx="2" fill="currentColor" />
                    <rect x="128" y="26" width="22" height="26" rx="2" fill="currentColor" />
                    <rect className="win" x="36" y="22" width="4" height="4" rx="0.5" />
                    <rect className="win" x="44" y="22" width="4" height="4" rx="0.5" />
                    <rect className="win" x="36" y="30" width="4" height="4" rx="0.5" />
                    <rect className="win" x="44" y="30" width="4" height="4" rx="0.5" />
                    <rect className="win" x="84" y="16" width="4" height="4" rx="0.5" />
                    <rect className="win" x="92" y="16" width="4" height="4" rx="0.5" />
                    <rect className="win" x="84" y="24" width="4" height="4" rx="0.5" />
                    <rect className="win" x="92" y="24" width="4" height="4" rx="0.5" />
                    <rect className="win" x="112" y="26" width="3.5" height="3.5" rx="0.5" />
                    <rect className="win" x="118" y="26" width="3.5" height="3.5" rx="0.5" />
                  </g>
                </svg>
                <svg
                  className="skill-empty-search"
                  viewBox="0 0 64 64"
                  width="52"
                  height="52"
                  fill="none"
                >
                  <circle cx="28" cy="28" r="14" stroke="currentColor" strokeWidth="4.5" />
                  <path
                    d="M39 39 L52 52"
                    stroke="currentColor"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>
            <p>
              کسی با این مهارت متاسفانه نمی‌شناسیم. خیلی خوشحال می‌شیم اگر کسی رو می‌شناسی به ما معرفی
              کنی.
            </p>
            <a
              className="btn btn-primary skill-empty-invite"
              href={buildInviteMessagingUrl(
                '',
                buildEmptySkillInviteMessage(filter, user.name),
              )}
            >
              دعوت
            </a>
          </div>
        ) : (
          <div className="profile-grid">
            {shownProfiles.map((p) => {
              const skill = skills.find((s) => s.id === p.skillId)
              const isOwn = p.userId === user.id
              const canPropose = Boolean(p.userId) && !isOwn
              const existingProposal = sentByProfileId.get(p.id)
              const canEditExisting =
                existingProposal &&
                existingProposal.status !== 'accepted' &&
                existingProposal.status !== 'declined'
              const questions =
                skill?.questions || Object.keys(p.answers || {}).map((id) => ({ id, label: id }))

              return (
                <article key={p.id} className="profile-card">
                  <header>
                    <div className="profile-identity">
                      <SkillAvatar
                        avatar={
                          p.avatar ||
                          (skill?.avatar
                            ? {
                                ...skill.avatar,
                                seed: [...p.name].reduce((s, c) => s + c.charCodeAt(0), 0) % 360,
                                initial: p.name.charAt(0) || '?',
                              }
                            : null)
                        }
                      />
                      <div>
                        <h2>{p.name}</h2>
                        <span className="profile-skill">{p.skillName}</span>
                      </div>
                    </div>
                    {p.lastLoginAt && (
                      <span className="profile-last-login">
                        آخرین ورود: {formatAgo(p.lastLoginAt)}
                      </span>
                    )}
                  </header>
                  <ul>
                    {questions.map((q) => {
                      if (!p.answers?.[q.id]) return null
                      return (
                        <li key={q.id}>
                          <strong>{q.label}</strong>
                          <span>{p.answers[q.id]}</span>
                        </li>
                      )
                    })}
                  </ul>

                  {canPropose && (
                    <div className="collab-box">
                      {composeFor === p.id ? (
                        <>
                          <textarea
                            className="skill-input collab-textarea"
                            placeholder="متن پیشنهاد همکاری…"
                            value={composeText}
                            onChange={(e) => setComposeText(e.target.value)}
                            maxLength={500}
                            rows={3}
                          />
                          <div className="proposal-actions">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={composeBusy || composeText.trim().length < 5}
                              onClick={() => submitProposal(p.id)}
                            >
                              {composeBusy ? '…' : editingProposalId ? 'ذخیره' : 'ارسال'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={composeBusy}
                              onClick={() => {
                                setComposeFor(null)
                                setEditingProposalId(null)
                                setComposeText('')
                              }}
                            >
                              انصراف
                            </button>
                          </div>
                        </>
                      ) : existingProposal ? (
                        <div>
                          <div className="proposal-actions">
                            <button type="button" className="btn btn-navy btn-sm" disabled>
                              {PROPOSAL_STATUS[existingProposal.status]}
                            </button>
                            {canEditExisting && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => {
                                  setComposeFor(p.id)
                                  setEditingProposalId(existingProposal.id)
                                  setComposeText(existingProposal.message)
                                  setComposeMsg('')
                                }}
                              >
                                ویرایش
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={composeBusy}
                              onClick={() => removeProposal(existingProposal.id)}
                            >
                              حذف
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setComposeFor(p.id)
                            setEditingProposalId(null)
                            setComposeText('')
                            setComposeMsg('')
                          }}
                        >
                          پیشنهاد همکاری
                        </button>
                      )}
                      {composeMsg && composeMsgFor === p.id && (
                        <p className="compose-feedback" role="status">
                          {composeMsg}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
            {moreProfiles && <div ref={endProfiles} className="list-end" aria-hidden />}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  )
}
