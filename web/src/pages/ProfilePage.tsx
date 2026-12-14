import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useFeatures } from '../useFeatures'
import {
  addMySkill,
  ApiError,
  clearUserToken,
  deleteMyAccount,
  deleteMySkill,
  fetchMe,
  fetchMyOrders,
  fetchMyProfiles,
  fetchProjects,
  fetchSkills,
  getUserToken,
  keptAnswer,
  logoutUser,
  reviewMyOrder,
  removeProfilePhoto,
  updateMe,
  uploadProfilePhoto,
  updateMySkill,
} from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import MessageMenu from '../components/MessageMenu'
import OrderPrice from '../components/OrderPrice'
import InviteCard from '../components/InviteCard'
import LevelCard from '../components/LevelCard'
import MissionsTab from '../components/MissionsTab'
import { BackButton, OptionsButton } from '../components/RoundButton'
import SkillAvatar from '../components/SkillAvatar'
import type { Order, Skill, SkillProfile, User } from '../types'
import { formatDate, formatTime, STATUS_LABEL } from '../utils'
import { useShowMore } from '../usePaging'
import { latinInput } from '../latinKeys'
import ImageCrop from '../components/ImageCrop'
import { BlockedSheet } from '../components/Safety'

type ProfileTab = 'orders' | 'missions' | 'skills' | 'favorites'
const PROFILE_TABS: [ProfileTab, string][] = [
  ['orders', 'سفارش‌ها'],
  // The café's missions (product owner, 2026-11-24): MissionsTab.
  ['missions', 'ماموریت‌ها'],
  ['skills', 'مهارت‌ها'],
  ['favorites', 'علاقه‌مندی‌ها'],
]
/** How long "saved" stays under an order after its rating is saved. */
const REVIEW_SAVED_NOTE_MS = 2500

/** An order rated above this many stars puts what was in it on the favourites tab. */
const FAVORITE_ABOVE_STARS = 3
const tabFrom = (key: string) => PROFILE_TABS.find(([k]) => k === key)?.[0]

/** The options open this far under their button, clear of its shadow. */
const OPTIONS_MENU_GAP_PX = 12

export default function ProfilePage() {
  const navigate = useNavigate()
  // What an earlier tab already read is used for the first render, so coming back here shows it at once.
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  const [inviteCount, setInviteCount] = useState(0)

  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [password, setPassword] = useState('')
  const [smsOn, setSmsOn] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [profiles, setProfiles] = useState<SkillProfile[]>(
    () => keptAnswer<{ profiles: SkillProfile[] }>('myProfiles')?.profiles ?? [],
  )
  const [skills, setSkills] = useState<Skill[]>(() => keptAnswer<{ skills: Skill[] }>('skills')?.skills ?? [])
  const [orders, setOrders] = useState<Order[]>(() => keptAnswer<{ orders: Order[] }>('myOrders')?.orders ?? [])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Set when the server would not open this profile: Club B Plan is on, and this member has neither a
  // subscription nor the cafe's network. Holds the server's explanation, shown in place of the profile.
  const [clubGate, setClubGate] = useState('')
  const [msg, setMsg] = useState('')
  const [mode, setMode] = useState<'view' | 'edit'>('view')
  const [blockedOpen, setBlockedOpen] = useState(false)
  // The options button, while its menu is open: the menu is drawn around it.
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null)
  // The open tab. Orders first; arriving at /profile#skills or #favorites opens that one.
  const hash = useLocation().hash.slice(1)
  // Favourites: what I ordered in the orders I rated above 3 stars, each item once. Best rating first, then
  // the most recent. Worked out from the orders, so a new rating shows here at once.
  const favorites = useMemo(() => {
    const byItem = new Map<string, { key: string; name: string; rating: number; times: number; lastAt: string }>()
    for (const o of orders) {
      if (!o.rating || o.rating <= FAVORITE_ABOVE_STARS) continue
      for (const it of o.items) {
        const key = it.id || it.name
        const seen = byItem.get(key)
        if (!seen) {
          byItem.set(key, { key, name: it.name, rating: o.rating, times: 1, lastAt: o.createdAt })
          continue
        }
        seen.times += 1
        seen.rating = Math.max(seen.rating, o.rating)
        if (o.createdAt > seen.lastAt) seen.lastAt = o.createdAt
      }
    }
    return [...byItem.values()].sort((a, b) => b.rating - a.rating || b.lastAt.localeCompare(a.lastAt))
  }, [orders])
  // My orders are all read (the favourites are worked out from them) but shown a page at a time.
  const { shown: shownOrders, hasMore: moreOrders, endRef: endOrders } = useShowMore(orders)
  // Skills can be switched off in the admin panel; then the profile has no skills tab.
  const { skillsProjects } = useFeatures()
  const tabs = PROFILE_TABS.filter(([key]) => key !== 'skills' || skillsProjects)
  const [tab, setTab] = useState<ProfileTab>(() => tabFrom(hash) ?? 'orders')
  // The skills tab asked for (an old link) while skills are off: orders instead.
  useEffect(() => {
    if (tab === 'skills' && !skillsProjects) setTab('orders')
  }, [tab, skillsProjects])
  // A link to another tab while the profile is already open (the menu's "your order is in" link) switches to it.
  useEffect(() => {
    const asked = tabFrom(hash)
    if (asked) setTab(asked)
  }, [hash])
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false)
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, { rating: number; review: string }>>({})
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null)
  // The rated order whose rating and comment are open again for a change; a rated order otherwise shows them
  // as saved, with no box.
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null)
  // The order whose rating was just saved: "saved" shows under it for a moment, and nowhere else.
  const [reviewSavedId, setReviewSavedId] = useState<string | null>(null)
  const reviewSavedTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(reviewSavedTimer.current), [])

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editAnswers, setEditAnswers] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const [newSkillId, setNewSkillId] = useState('')
  const [newAnswers, setNewAnswers] = useState<Record<string, string>>({})

  const canAddSkill = Boolean(user && user.contact)
  const ownedSkillIds = useMemo(() => new Set(profiles.map((p) => p.skillId)), [profiles])
  const availableSkills = skills.filter((s) => !ownedSkillIds.has(s.id))
  const selectedNewSkill = skills.find((s) => s.id === newSkillId) || null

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

  // The invites badge, only while projects are on: while they are off the server refuses the read, and a refusal
  // is not kept, so asking anyway sent it again on every visit to this tab.
  const signedInId = user?.id
  useEffect(() => {
    if (!signedInId || !skillsProjects) return
    let live = true
    fetchProjects()
      .then((projects) => {
        if (!live) return
        setInviteCount(
          projects.invited.filter((i) => i.invite.status === 'pending' && i.invite.approved !== false).length +
            (projects.incomingRequests || []).length,
        )
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [signedInId, skillsProjects])

  useEffect(() => {
    if (!user) return
    setName(user.name)
    setContact(user.contact || '')
    setSmsOn(user.smsNotifications !== false)
    setPassword('')
    setError('')
    setMsg('')
    setMode('view')
    setMenuAnchor(null)
    setAdding(false)
    setEditingId(null)
    if (!keptAnswer('myProfiles') || !keptAnswer('myOrders')) setLoading(true)
    Promise.all([fetchMyProfiles(), fetchSkills(), fetchMyOrders()])
      .then(([mine, skillData, myOrders]) => {
        setProfiles(mine.profiles)
        setSkills(skillData.skills)
        setOrders(myOrders.orders)
        setUser(mine.user)
        const drafts: Record<string, { rating: number; review: string }> = {}
        for (const o of myOrders.orders) {
          drafts[o.id] = {
            rating: o.rating || 0,
            review: o.review || '',
          }
        }
        setReviewDrafts(drafts)
      })
      .catch((e) => {
        if (e instanceof ApiError && e.code === 'CLUB_REQUIRED') setClubGate(e.message)
        else setError(e instanceof Error ? e.message : 'بارگذاری پروفایل ناموفق بود')
      })
      .finally(() => setLoading(false))
  }, [user?.id])

  async function submitReview(orderId: string) {
    const draft = reviewDrafts[orderId]
    if (!draft || draft.rating < 1) {
      setError('لطفاً امتیاز را انتخاب کن')
      return
    }
    setReviewBusyId(orderId)
    setError('')
    try {
      const res = await reviewMyOrder(orderId, {
        rating: draft.rating,
        review: draft.review,
      })
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)))
      // Saved: the box closes, the saved rating and comment are shown, and a short note under that order says so.
      setEditingReviewId(null)
      setReviewSavedId(orderId)
      window.clearTimeout(reviewSavedTimer.current)
      reviewSavedTimer.current = window.setTimeout(() => setReviewSavedId(null), REVIEW_SAVED_NOTE_MS)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت نظر ناموفق بود')
    } finally {
      setReviewBusyId(null)
    }
  }

  useEffect(() => {
    if (loading || mode !== 'view') return
    // The router's own fragment (`/#/profile#orders`), not the address's: with hash routing the address's
    // fragment is the whole route.
    if (hash !== 'orders') return
    requestAnimationFrame(() => {
      document.getElementById('orders')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [loading, mode, orders.length, hash])

  async function handleLogout() {
    await logoutUser()
    setUser(null)
    setInviteCount(0)
  }

  // The profile photo: chosen from the phone, cropped to a square and sent at once (not with "save").
  const photoInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState('')
  // The chosen picture, waiting in the round cropper before it is sent.
  const [cropping, setCropping] = useState<File | null>(null)

  async function choosePhoto(file: File) {
    setCropping(null)
    setPhotoBusy(true)
    setPhotoError('')
    try {
      const res = await uploadProfilePhoto(file)
      setUser(res.user)
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'ذخیره عکس ناموفق بود')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function dropPhoto() {
    setPhotoBusy(true)
    setPhotoError('')
    try {
      const res = await removeProfilePhoto()
      setUser(res.user)
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'حذف عکس ناموفق بود')
    } finally {
      setPhotoBusy(false)
    }
  }

  async function saveAccount(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setMsg('')
    try {
      const payload: {
        name?: string
        contact?: string
        password?: string
        smsNotifications?: boolean
      } = {
        name: name.trim(),
        smsNotifications: smsOn,
      }
      if (contact.trim()) payload.contact = contact.trim()
      if (password) payload.password = password
      const res = await updateMe(payload)
      setUser(res.user)
      setPassword('')
      setMsg('اطلاعات ذخیره شد')
      setMode('view')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ذخیره ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  function startEdit(p: SkillProfile) {
    setEditingId(p.id)
    setEditAnswers({ ...(p.answers || {}) })
    setAdding(false)
    setMsg('')
    setError('')
  }

  async function saveSkillEdit(e: FormEvent) {
    e.preventDefault()
    if (!editingId) return
    setSaving(true)
    setError('')
    try {
      const res = await updateMySkill(editingId, { answers: editAnswers })
      setProfiles((prev) => prev.map((p) => (p.id === res.profile.id ? res.profile : p)))
      setUser(res.user)
      setEditingId(null)
      setMsg('مهارت به‌روز شد')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ویرایش مهارت ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  async function removeSkill(id: string) {
    if (!confirm('این مهارت حذف شود؟')) return
    setSaving(true)
    setError('')
    try {
      const res = await deleteMySkill(id)
      setProfiles((prev) => prev.filter((p) => p.id !== id))
      setUser(res.user)
      if (editingId === id) setEditingId(null)
      setMsg('مهارت حذف شد')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حذف مهارت ناموفق بود')
    } finally {
      setSaving(false)
    }
  }

  // Deleting the account is asked for in "edit profile" and confirmed in a sheet that rises from the bottom.
  async function removeAccount() {
    setSaving(true)
    setError('')
    try {
      await deleteMyAccount()
      await handleLogout()
    } catch (err) {
      setDeleteSheetOpen(false)
      setError(err instanceof Error ? err.message : 'حذف اکانت ناموفق بود')
      setSaving(false)
    }
  }

  async function saveNewSkill(e: FormEvent) {
    e.preventDefault()
    if (!selectedNewSkill) return
    setSaving(true)
    setError('')
    try {
      const res = await addMySkill({ skillId: selectedNewSkill.id, answers: newAnswers })
      setProfiles((prev) => [res.profile, ...prev])
      setUser(res.user)
      setAdding(false)
      setNewSkillId('')
      setNewAnswers({})
      setMsg('مهارت جدید اضافه شد')
      // Straight to the skills page, on the category that was just registered.
      navigate(`/skills?skill=${encodeURIComponent(res.profile.skillName)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'افزودن مهارت ناموفق بود')
    } finally {
      setSaving(false)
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

  if (!user) return <Navigate to="/skills" replace />

  if (clubGate) {
    return (
      <div className="skills-page has-appbar profile-page">
        <CommunityAppBar user={user} inviteCount={inviteCount} onUserChange={setUser} onLogout={handleLogout} />
        <div className="app-shell">
          <div className="club-gate" role="status">
            <h1>کلاب بی‌پلن</h1>
            <p>{clubGate}</p>
            <button type="button" className="btn btn-ghost" onClick={handleLogout}>
              خروج از حساب
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="skills-page has-appbar profile-page">
      <CommunityAppBar user={user} inviteCount={inviteCount} onUserChange={setUser} onLogout={handleLogout} />

      {/* No app bar. Viewing: a row like a chat's top row, fixed at the top: my name capsule (picture, name,
          email) and the options button beside it. Editing: back and the title. */}
      {mode === 'edit' ? (
        <header className="profile-page-appbar">
          <div className="profile-page-appbar-spacer" aria-hidden />
          <h1>ویرایش پروفایل</h1>
          <BackButton
            onClick={() => {
              setMode('view')
              setPassword('')
              setError('')
              setMsg('')
            }}
          />
        </header>
      ) : (
        <header className="profile-top">
          <OptionsButton label="گزینه‌های پروفایل" onOpen={setMenuAnchor} />
          <div className="social-chat-peer profile-top-capsule">
            <span className="social-chat-avatar">
              <SkillAvatar avatar={user.avatar} size="sm" />
            </span>
            <strong>{user.name}</strong>
            <span dir="auto">{user.contact || 'راه ارتباطی ثبت نشده'}</span>
          </div>
        </header>
      )}

      {/* The profile's options: just the menu under the button, with no focus. */}
      {blockedOpen && <BlockedSheet onClose={() => setBlockedOpen(false)} />}
      {menuAnchor && (
        <MessageMenu
          anchor={menuAnchor}
          mine
          plain
          gap={OPTIONS_MENU_GAP_PX}
          label="گزینه‌های پروفایل"
          actions={[
            {
              label: 'ویرایش پروفایل',
              run: () => {
                setMode('edit')
                setMsg('')
                setError('')
                setName(user.name)
                setContact(user.contact || '')
                setSmsOn(user.smsNotifications !== false)
                setPassword('')
              },
            },
            // The people I blocked, to see and unblock (product owner, 2026-11-22).
            { label: 'کاربران مسدود', run: () => setBlockedOpen(true) },
            { label: 'خروج از حساب', disabled: saving, run: handleLogout },
          ]}
          onClose={() => setMenuAnchor(null)}
        />
      )}

      <div className="app-shell profile-page-body">
        {loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : mode === 'edit' ? (
          <>
            {/* The member's picture everywhere: their photo, else their first skill's icon, else a plain person. */}
            <section className="profile-photo">
              <SkillAvatar avatar={user.avatar} size="lg" className="profile-photo-avatar" />
              <div className="profile-photo-actions">
                {/* Two ways in (product owner, 2026-11-21): the camera opens at once; the gallery goes through the
                    phone's own menu, which a website cannot skip. */}
                <button
                  type="button"
                  className="btn btn-navy btn-sm"
                  disabled={photoBusy}
                  onClick={() => cameraInput.current?.click()}
                >
                  {photoBusy ? '…' : 'دوربین'}
                </button>
                <button
                  type="button"
                  className="btn btn-navy btn-sm"
                  disabled={photoBusy}
                  onClick={() => photoInput.current?.click()}
                >
                  گالری
                </button>
                {user.hasPhoto && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={photoBusy} onClick={dropPhoto}>
                    حذف عکس
                  </button>
                )}
              </div>
              <p className="profile-photo-note">
                {user.hasPhoto
                  ? 'همه اعضا این عکس را کنار نامت می‌بینند.'
                  : 'بدون عکس، آیکون اولین مهارتت نشان داده می‌شود.'}
              </p>
              {photoError && <p className="error-text">{photoError}</p>}
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
                    setPhotoError('فقط عکس می‌شود گذاشت')
                    return
                  }
                  setCropping(file)
                }}
              />
              {/* The front camera, straight away. */}
              <input
                ref={cameraInput}
                type="file"
                accept="image/*"
                capture="user"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
                    setPhotoError('فقط عکس می‌شود گذاشت')
                    return
                  }
                  setCropping(file)
                }}
              />
              {cropping && (
                <ImageCrop
                  file={cropping}
                  mode="circle"
                  confirmLabel="تایید"
                  onDone={choosePhoto}
                  onCancel={() => setCropping(null)}
                />
              )}
            </section>
            <form className="profile-editor-form" onSubmit={saveAccount}>
              <label className="skill-q">
                <span>نام</span>
                <input
                  className="skill-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  required
                />
              </label>
              <label className="skill-q">
                <span>ایمیل یا شماره تماس</span>
                <input
                  className="skill-input"
                  value={contact}
                  onChange={latinInput(setContact)}
                  maxLength={80}
                  required
                />
              </label>
              <div className="password-field">
                <input
                  className="skill-input"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="رمز جدید (اختیاری)"
                  value={password}
                  onChange={latinInput(setPassword)}
                  minLength={4}
                />
                <button type="button" className="password-toggle" onClick={() => setShowPassword((v) => !v)}>
                  {showPassword ? 'مخفی' : 'نمایش'}
                </button>
              </div>
              {/* The news reaches the member the way they signed up. Emails for an email address always go, with
                  no switch (product owner, 2026-11-24); text messages for a mobile number keep theirs. */}
              {!contact.includes('@') && (
                <div className="profile-email-setting">
                  <div>
                    <strong>پیامک‌های سوشال کلاب</strong>
                    <p>دعوت به پروژه، درخواست همکاری و پذیرفته‌شدن درخواست‌ها به شماره‌ات هم پیامک می‌شود.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={smsOn}
                    className={`flag-switch${smsOn ? ' on' : ''}`}
                    onClick={() => setSmsOn((v) => !v)}
                  >
                    {smsOn ? 'روشن' : 'خاموش'}
                  </button>
                </div>
              )}
              <div className="proposal-actions">
                <button className="btn btn-navy" type="submit" disabled={saving}>
                  {saving ? '…' : 'ذخیره اطلاعات'}
                </button>
                <button className="btn btn-ghost" type="button" disabled={saving} onClick={() => setMode('view')}>
                  انصراف
                </button>
              </div>
            </form>
            {error && <p className="error-text">{error}</p>}
            {msg && <p className="compose-feedback">{msg}</p>}

            <section className="profile-danger-zone">
              <div>
                <h3>حذف اکانت</h3>
                <p>اکانت، مهارت‌ها، پیشنهادها، پروژه‌ها و همهٔ گفتگوهایت با دیگران (برای هر دو طرف) برای همیشه پاک می‌شوند.</p>
              </div>
              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={saving}
                onClick={() => setDeleteSheetOpen(true)}
              >
                حذف اکانت
              </button>
            </section>

            {deleteSheetOpen &&
              createPortal(
                <>
                  <div className="sheet-backdrop" onClick={() => !saving && setDeleteSheetOpen(false)} />
                  <div className="sheet confirm-sheet" role="dialog" aria-modal aria-labelledby="delete-account-title">
                    <h2 id="delete-account-title">اکانت حذف شود؟</h2>
                    <p>
                      اکانت «{user.name}» با همهٔ مهارت‌ها، پیشنهادها و پروژه‌های مرتبطش پاک می‌شود، و گفتگوهایت با
                      دیگران برای هر دو طرف. این کار دائمی است و قابل برگشت نیست.
                    </p>
                    <button type="button" className="btn btn-danger" disabled={saving} onClick={removeAccount}>
                      {saving ? 'در حال حذف…' : 'بله، اکانت را حذف کن'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={saving}
                      autoFocus
                      onClick={() => setDeleteSheetOpen(false)}
                    >
                      انصراف
                    </button>
                  </div>
                </>,
                document.body,
              )}
          </>
        ) : (
          <>
            <LevelCard xp={user.xp ?? 0} />
            <InviteCard user={user} />

            {/* What is mine, in three tabs: orders, skills, favourites. */}
            <div className="hub-tabs profile-tabs" role="tablist" aria-label="بخش‌های پروفایل">
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={`hub-tab${tab === key ? ' active' : ''}`}
                  // The tab is kept in the address too, so a reload or the back button returns to it.
                  onClick={() => navigate({ hash: key }, { replace: true })}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'skills' && skillsProjects && (
              <section className="profile-editor-skills">
                <div className="profile-editor-skills-head">
                  {canAddSkill && availableSkills.length > 0 && !adding && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setAdding(true)
                        setEditingId(null)
                        setNewSkillId(availableSkills[0]?.id || '')
                        setNewAnswers({})
                      }}
                    >
                      افزودن مهارت
                    </button>
                  )}
                </div>

                {!canAddSkill && <p className="muted-line">بعد از تکمیل پروفایل می‌تونی چند مهارت ثبت کنی.</p>}

                {adding && selectedNewSkill && (
                  <form className="complete-card" onSubmit={saveNewSkill}>
                    <p className="skill-label">مهارت جدید</p>
                    <div className="skill-cats">
                      {availableSkills.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`skill-pick${newSkillId === s.id ? ' active' : ''}`}
                          onClick={() => {
                            setNewSkillId(s.id)
                            setNewAnswers({})
                          }}
                        >
                          <SkillAvatar
                            size="sm"
                            avatar={s.avatar ? { ...s.avatar, seed: 0, initial: s.name.charAt(0) || '?' } : null}
                          />
                          <span>{s.name}</span>
                        </button>
                      ))}
                    </div>
                    <div className="skill-questions">
                      {selectedNewSkill.questions.map((q) => (
                        <label key={q.id} className="skill-q">
                          <span>{q.label}</span>
                          <input
                            className="skill-input"
                            value={newAnswers[q.id] || ''}
                            onChange={(e) => setNewAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                            maxLength={200}
                            required
                          />
                        </label>
                      ))}
                    </div>
                    <div className="proposal-actions">
                      <button className="btn btn-primary" type="submit" disabled={saving}>
                        {saving ? '…' : 'ثبت مهارت'}
                      </button>
                      <button
                        className="btn btn-ghost"
                        type="button"
                        onClick={() => setAdding(false)}
                        disabled={saving}
                      >
                        انصراف
                      </button>
                    </div>
                  </form>
                )}

                {profiles.length === 0 ? (
                  <p className="empty">هنوز مهارتی ثبت نکرده‌ای.</p>
                ) : (
                  <div className="profile-grid">
                    {profiles.map((p) => {
                      const skill = skills.find((s) => s.id === p.skillId)
                      const isEditing = editingId === p.id
                      return (
                        <article key={p.id} className="profile-card">
                          <header>
                            <div className="profile-identity">
                              <SkillAvatar avatar={p.avatar} size="sm" />
                              <div>
                                <h2>{p.skillName}</h2>
                                <span className="profile-skill">{p.profileComplete === false ? 'ناقص' : 'فعال'}</span>
                              </div>
                            </div>
                          </header>

                          {isEditing ? (
                            <form onSubmit={saveSkillEdit}>
                              <div className="skill-questions">
                                {(skill?.questions || []).map((q) => (
                                  <label key={q.id} className="skill-q">
                                    <span>{q.label}</span>
                                    <input
                                      className="skill-input"
                                      value={editAnswers[q.id] || ''}
                                      onChange={(e) =>
                                        setEditAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: e.target.value,
                                        }))
                                      }
                                      maxLength={200}
                                      required
                                    />
                                  </label>
                                ))}
                              </div>
                              <div className="proposal-actions">
                                <button className="btn btn-primary btn-sm" type="submit" disabled={saving}>
                                  ذخیره
                                </button>
                                <button
                                  className="btn btn-ghost btn-sm"
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                >
                                  انصراف
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <ul>
                                {(
                                  skill?.questions || Object.keys(p.answers || {}).map((id) => ({ id, label: id }))
                                ).map((q) =>
                                  p.answers?.[q.id] ? (
                                    <li key={q.id}>
                                      <strong>{q.label}</strong>
                                      <span>{p.answers[q.id]}</span>
                                    </li>
                                  ) : null,
                                )}
                              </ul>
                              <div className="proposal-actions">
                                <button type="button" className="btn btn-navy btn-sm" onClick={() => startEdit(p)}>
                                  ویرایش
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger-ghost btn-sm"
                                  onClick={() => removeSkill(p.id)}
                                  disabled={saving}
                                >
                                  حذف مهارت
                                </button>
                              </div>
                            </>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === 'missions' && <MissionsTab />}

            {tab === 'orders' && (
              <section id="orders" className="profile-orders">
                {orders.length === 0 ? (
                  <p className="empty">هنوز سفارشی با این اکانت ثبت نشده. از منو سفارش بده تا اینجا بیاید.</p>
                ) : (
                  <div className="profile-order-list">
                    {shownOrders.map((o) => {
                      const draft = reviewDrafts[o.id] || { rating: o.rating || 0, review: o.review || '' }
                      return (
                        <article key={o.id} className="profile-order-card">
                          <header>
                            <div>
                              <strong>
                                {o.seat ? `صندلی ${o.seat}` : 'بدون صندلی'}
                                {o.skillName ? ` · ${o.skillName}` : ''}
                              </strong>
                              <span>
                                {formatDate(o.createdAt)} {formatTime(o.createdAt)}
                              </span>
                            </div>
                            <span className={`badge ${o.status}`}>{STATUS_LABEL[o.status] || o.status}</span>
                          </header>
                          <ul>
                            {o.items.map((it) => (
                              <li key={it.id + it.name}>
                                {it.name} × {it.qty}
                              </li>
                            ))}
                          </ul>
                          <footer>
                            <span>جمع</span>
                            <strong>
                              <OrderPrice order={o} />
                            </strong>
                          </footer>
                          {o.note ? <p className="profile-order-note">یادداشت: {o.note}</p> : null}
                          {/* Until the café accepts it, the order can be changed (product owner, 2026-11-24): in
                              the menu's own order sheet, which comes back here once it is saved. */}
                          {o.editable && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm profile-order-edit"
                              onClick={() => navigate('/', { state: { editOrderId: o.id } })}
                            >
                              ویرایش سفارش
                            </button>
                          )}

                          {o.status !== 'cancelled' && (
                            <div className="profile-order-review">
                              <p className="skill-label">امتیاز و نظر</p>
                              {o.rating && editingReviewId !== o.id ? (
                                // Already rated: the stars and the comment as they were saved, and a way to change them.
                                <>
                                  <div
                                    className="profile-order-stars saved"
                                    role="img"
                                    aria-label={`${o.rating} ستاره`}
                                  >
                                    {[1, 2, 3, 4, 5].map((n) => (
                                      <span
                                        key={n}
                                        className={`profile-star${(o.rating || 0) >= n ? ' on' : ''}`}
                                        aria-hidden
                                      >
                                        ★
                                      </span>
                                    ))}
                                  </div>
                                  {o.review && <p className="profile-order-review-text">{o.review}</p>}
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => {
                                      setReviewDrafts((prev) => ({
                                        ...prev,
                                        [o.id]: { rating: o.rating || 0, review: o.review || '' },
                                      }))
                                      setEditingReviewId(o.id)
                                    }}
                                  >
                                    به‌روزرسانی نظر
                                  </button>
                                </>
                              ) : (
                                // Not rated yet, or being changed: the stars to pick and the comment box.
                                <>
                                  <div className="profile-order-stars" role="group" aria-label="امتیاز">
                                    {[1, 2, 3, 4, 5].map((n) => (
                                      <button
                                        key={n}
                                        type="button"
                                        className={`profile-star${draft.rating >= n ? ' on' : ''}`}
                                        aria-label={`${n} ستاره`}
                                        onClick={() =>
                                          setReviewDrafts((prev) => ({
                                            ...prev,
                                            [o.id]: { ...draft, rating: n },
                                          }))
                                        }
                                      >
                                        ★
                                      </button>
                                    ))}
                                  </div>
                                  <textarea
                                    className="skill-input"
                                    placeholder="نظرت درباره سفارش…"
                                    value={draft.review}
                                    maxLength={500}
                                    rows={2}
                                    onChange={(e) =>
                                      setReviewDrafts((prev) => ({
                                        ...prev,
                                        [o.id]: { ...draft, review: e.target.value },
                                      }))
                                    }
                                  />
                                  <div className="profile-order-review-actions">
                                    <button
                                      type="button"
                                      className="btn btn-navy btn-sm"
                                      disabled={reviewBusyId === o.id || draft.rating < 1}
                                      onClick={() => submitReview(o.id)}
                                    >
                                      {reviewBusyId === o.id ? '…' : o.rating ? 'ذخیره نظر' : 'ثبت نظر'}
                                    </button>
                                    {o.rating && (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        disabled={reviewBusyId === o.id}
                                        onClick={() => setEditingReviewId(null)}
                                      >
                                        انصراف
                                      </button>
                                    )}
                                  </div>
                                </>
                              )}
                              {reviewSavedId === o.id && (
                                <p className="profile-order-review-saved" role="status">
                                  نظر ثبت شد
                                </p>
                              )}
                            </div>
                          )}
                        </article>
                      )
                    })}
                    {moreOrders && <div ref={endOrders} className="list-end" aria-hidden />}
                  </div>
                )}
              </section>
            )}

            {tab === 'favorites' && (
              <section className="profile-favorites">
                {favorites.length === 0 ? (
                  <p className="empty">
                    هنوز علاقه‌مندی‌ای نداری. به سفارشی که دوست داشتی بیشتر از ۳ ستاره بده تا آیتم‌هایش اینجا بیایند.
                  </p>
                ) : (
                  <ul className="favorite-list">
                    {favorites.map((f) => (
                      <li key={f.key} className="favorite-row">
                        <div>
                          <strong>{f.name}</strong>
                          <span>
                            {f.times > 1 ? `${f.times.toLocaleString('fa-IR')} بار سفارش · ` : ''}
                            آخرین بار {formatDate(f.lastAt)}
                          </span>
                        </div>
                        <span
                          className="favorite-stars"
                          role="img"
                          aria-label={`${f.rating.toLocaleString('fa-IR')} ستاره`}
                        >
                          {'★'.repeat(f.rating)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {error && <p className="error-text">{error}</p>}
            {msg && <p className="compose-feedback">{msg}</p>}
          </>
        )}
      </div>
    </div>
  )
}
