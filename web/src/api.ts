import type {
  Accounting,
  AdminInviteRow,
  AppliedDiscount,
  BotLevel,
  Campaign,
  Department,
  CollabProposal,
  GameKind,
  IncomingJoinRequestView,
  MenuItem,
  Order,
  OrderStatus,
  PaymentType,
  ProfileAccess,
  Project,
  ProjectInvite,
  ProjectInviteView,
  ProjectJoinRequest,
  Skill,
  SkillAvatarData,
  SkillProfile,
  SocialMessage,
  SocialPeer,
  SocialThread,
  SoloGameKind,
  User,
} from './types'
import { noteServerBuild } from './appVersion'

const ADMIN_KEY = 'planb_admin_token'
const USER_KEY = 'planb_user_token'

/** Fired on `window` when the panel's session ends, so the panel shows its sign-in again. */
export const ADMIN_AUTH_EVENT = 'planb:admin-auth'

export function getAdminToken() {
  return localStorage.getItem(ADMIN_KEY) || ''
}

export function setAdminToken(token: string) {
  localStorage.setItem(ADMIN_KEY, token)
  window.dispatchEvent(new Event(ADMIN_AUTH_EVENT))
}

export function clearAdminToken() {
  localStorage.removeItem(ADMIN_KEY)
}

export function getUserToken() {
  return localStorage.getItem(USER_KEY) || ''
}

/** Fired on `window` when a member signs in or out, so the live connection can follow the new token. */
export const AUTH_CHANGED_EVENT = 'planb:auth'

export function setUserToken(token: string) {
  localStorage.setItem(USER_KEY, token)
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
}

export function clearUserToken() {
  localStorage.removeItem(USER_KEY)
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
}

/** A refusal from the server: its message, and its code when the server names the reason (e.g. CLUB_REQUIRED). */
export class ApiError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

// What the tab pages show is read from the server once and then kept here for the visit, so moving between
// the tabs does not read it all again. A kept answer is dropped when something happens that could have changed
// it: a change this member makes themselves (any request that is not a read), a live event from the server
// (see realtime.ts), signing in or out, or coming back to the app after it was in the background for a while.
// The next page that needs that answer then reads it afresh.
const kept = new Map<string, unknown>()
const reading = new Map<string, Promise<unknown>>()
const BACKGROUND_STALE_MS = 30_000

/** A kept answer, if there is one, without asking the server: for a page's very first render. */
export function keptAnswer<T>(key: string): T | undefined {
  return kept.get(key) as T | undefined
}

/** Drops kept answers: the named ones, or all of them. */
export function forgetAnswers(...keys: string[]) {
  if (keys.length === 0) {
    kept.clear()
    reading.clear()
    return
  }
  for (const key of keys) {
    kept.delete(key)
    reading.delete(key)
  }
}

function keep<T>(key: string, read: () => Promise<T>): Promise<T> {
  if (kept.has(key)) return Promise.resolve(kept.get(key) as T)
  // Two pages asking at once share one request.
  const running = reading.get(key) as Promise<T> | undefined
  if (running) return running
  const started = read()
    .then((answer) => {
      // Dropped while it was on its way: it may already be out of date, so it is handed over but not kept.
      if (reading.get(key) === started) kept.set(key, answer)
      return answer
    })
    .finally(() => {
      if (reading.get(key) === started) reading.delete(key)
    })
  reading.set(key, started)
  return started
}

/**
 * What a change in the chats can leave out of date (product owner, 2026-11-24: switching tabs reads nothing the
 * app already has; a change drops what it touches, and the tab reads it again when next shown): the chat lists,
 * the cards they carry, the games waiting for a move, and the leaderboard (a game won gives XP).
 */
export const CHAT_ANSWERS = ['threads', 'threadsList', 'projects', 'proposals', 'funTurns', 'leaderboard']

/** Which kept answers a change made through `url` can touch. Anything not listed here drops them all. */
function answersTouchedBy(url: string): string[] {
  if (url.startsWith('/api/social/')) return CHAT_ANSWERS
  if (url.startsWith('/api/proposals') || url.startsWith('/api/projects')) return CHAT_ANSWERS
  if (url.startsWith('/api/missions')) return ['missions']
  if (url.startsWith('/api/me/bot-level') || url.startsWith('/api/me/balance-best') || url.startsWith('/api/me/solo-best')) return ['me']
  if (url.startsWith('/api/me/orders') || url.startsWith('/api/orders') || url.startsWith('/api/guest/')) return ['myOrders']
  return []
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_CHANGED_EVENT, () => forgetAnswers())
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now()
    else if (hiddenAt && Date.now() - hiddenAt > BACKGROUND_STALE_MS) forgetAnswers()
  })
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  if (options.method && options.method !== 'GET' && url !== '/api/recommendations') forgetAnswers(...answersTouchedBy(url))
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  noteServerBuild(res.headers.get('X-App-Build'), res.headers.get('X-App-Version'))
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // The panel's session is over (signed out elsewhere, password changed, account turned off): back to sign-in.
    if (data.code === 'ADMIN_AUTH' && getAdminToken()) {
      clearAdminToken()
      window.dispatchEvent(new Event(ADMIN_AUTH_EVENT))
    }
    throw new ApiError(data.error || 'خطا در ارتباط با سرور', data.code)
  }
  return data as T
}

export type MenuAnswer = { popularIds?: string[]; menu: MenuItem[]; seatCount: number; maxPerItem?: number }

/**
 * The menu as last read, kept in memory and on the device (product owner, 2026-11-23: going back to the menu
 * must not load it again). The menu page shows it at once and reads a fresh copy quietly, which also updates
 * what is sold out.
 */
const MENU_KEY = 'planb-menu'
let lastMenu: MenuAnswer | null = (() => {
  try {
    const kept = JSON.parse(localStorage.getItem(MENU_KEY) || 'null')
    return kept && Array.isArray(kept.menu) ? (kept as MenuAnswer) : null
  } catch {
    return null
  }
})()

export function keptMenu() {
  return lastMenu
}

export async function fetchMenu() {
  const answer = await request<MenuAnswer>('/api/menu')
  lastMenu = answer
  try {
    localStorage.setItem(MENU_KEY, JSON.stringify(answer))
  } catch {
    // Private mode or full: kept in memory only, for this visit.
  }
  return answer
}

export function fetchAdminMenu() {
  return request<MenuAnswer>('/api/admin/menu', { headers: adminHeaders() })
}

export type PairRule = {
  source: string
  target: string
  priority: number
  active: boolean
  message: string
  automatic?: boolean
  rejected?: boolean
}

export type RecommendationPanel = {
  dismissalMinutes: number
  revision: number
  enabled: boolean
  limit: number
  menu: Pick<MenuItem, 'id' | 'name' | 'category' | 'department'>[]
  rules: PairRule[]
  suggestions: { source: string; target: string; count: number; total: number }[]
  stats: { shown: number; added: number; sales: number; profit: number; unknown: number }
}

export function recommendationsPanel(change?: Record<string, unknown>) {
  return request<RecommendationPanel>('/api/admin/recommendations', {
    headers: adminHeaders(),
    method: change ? 'PUT' : 'GET',
    body: JSON.stringify(change),
  })
}

export type CartChoice = { token: string; target: string; message: string }

export function cartSuggestions(items: { id: string; qty: number }[], signal: AbortSignal, discountCode?: string) {
  return request<{ choices: CartChoice[]; dismissalMinutes: number }>('/api/recommendations', {
    method: 'POST', body: JSON.stringify({ items, discountCode }), signal,
  })
}

export function noteSuggestion(token: string, event: 'shown' | 'added') {
  void fetch('/api/recommendations/events', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, event }), keepalive: true,
  }).catch(() => {})
}

/** A menu item as the staff form sends it. */
export type MenuItemInput = { category: string; name: string; price: number; desc: string }

export function adminCreateMenuItem(input: MenuItemInput) {
  return request<{ item: MenuItem }>('/api/admin/menu', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminUpdateMenuItem(id: string, input: MenuItemInput) {
  return request<{ item: MenuItem }>(`/api/admin/menu/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

/** The whole menu in a new order: every item's id once, in the order wanted. */
export function adminReorderMenu(ids: string[]) {
  return request<{ menu: MenuItem[] }>('/api/admin/menu/order', {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ ids }),
  })
}

export function adminDeleteMenuItem(id: string) {
  return request<{ ok: boolean }>(`/api/admin/menu/${id}`, { method: 'DELETE', headers: adminHeaders() })
}

/** Where a menu item's photo is; anyone may see it, and it never changes (a new photo gets a new id). */
export function menuPhotoUrl(photo: string) {
  return `/api/menu/photos/${encodeURIComponent(photo)}`
}

/** Sets a menu item's photo (a square JPEG from the cropper, ImageCrop.tsx `square`). */
export function adminSetMenuPhoto(id: string, photo: Blob) {
  return request<{ item: MenuItem }>(`/api/admin/menu/${id}/photo`, {
    method: 'PUT',
    headers: { ...adminHeaders(), 'Content-Type': photo.type || 'image/jpeg' },
    body: photo,
  })
}

export function adminRemoveMenuPhoto(id: string) {
  return request<{ item: MenuItem }>(`/api/admin/menu/${id}/photo`, { method: 'DELETE', headers: adminHeaders() })
}

// —— Expenses (admin › هزینه‌ها, product owner 2026-11-25) ——

/** One of the café's expenses: what it was for, how much (toman), who recorded it, and whether a receipt photo is attached. */
export type Expense = {
  id: string
  description: string
  amount: number
  photo: boolean
  by: string
  createdAt: string
  /** 'stock': recorded by itself when ingredients were bought (the store, or the purchase form). */
  kind?: 'stock'
}

/** One month (Iran's calendar) of the café's figures: profit = sales − cost − expenses; purchases shown beside. */
export type ProfitMonth = {
  key: string
  label: string
  orders: number
  sales: number
  deliveredOrders: number
  deliveredSales: number
  payments: Record<PaymentType | 'unrecorded', { orders: number; total: number }>
  costQuality: { estimated: number; incomplete: number; unverified: number }
  /** Known ingredient costs for the included orders. */
  cost: number
  /** The expenses other than buying ingredients. */
  expenses: number
  /** What was paid for ingredients that month (not taken off the profit again: they cost when sold). */
  purchases: number
  profit: number
}

/** One menu item's serving: its price, what its recipe costs, and what is left. Null cost: it has no recipe. */
export type ItemProfit = {
  id: string
  name: string
  category: string
  price: number
  cost: number | null
  profit: number | null
  /** The profit as a share of the price, in percent. */
  margin: number | null
  /** The recipe's ingredients whose cost is not known (the cost is then too low). */
  missing: string[]
}

export type CostIngredient = { id: string; name: string; unit: InventoryUnit; stock: number; unitCost: number | null }

export type ProfitView = { months: ProfitMonth[]; items: ItemProfit[]; ingredients: CostIngredient[] }

export function fetchProfit() {
  return request<ProfitView>('/api/admin/expenses/profit', { headers: adminHeaders() })
}

/** Ingredients bought: `amount` (in the ingredient's unit) for `paid` toman in all. The stock, the cost and an expense follow. */
export function adminRecordPurchase(ingredientId: string, amount: number, paid: number, note: string) {
  return request<{ expense: Expense; ingredient: CostIngredient }>('/api/admin/expenses/purchase', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ ingredientId, amount, paid, note }),
  })
}

export function fetchExpenses() {
  return request<{ expenses: Expense[]; total: number }>('/api/admin/expenses', { headers: adminHeaders() })
}

export function adminAddExpense(description: string, amount: number) {
  return request<{ expense: Expense }>('/api/admin/expenses', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ description, amount }),
  })
}

/** Attaches a photo (a JPEG made on the phone first, see AdminExpensesPage) to an expense. */
export function adminSetExpensePhoto(id: string, photo: Blob) {
  return request<{ expense: Expense }>(`/api/admin/expenses/${id}/photo`, {
    method: 'PUT',
    headers: { ...adminHeaders(), 'Content-Type': photo.type || 'image/jpeg' },
    body: photo,
  })
}

/**
 * An expense's photo, for showing: read with the panel's token (a receipt is not public), as an address on this
 * device. The caller lets it go (URL.revokeObjectURL) when done.
 */
export async function expensePhotoUrl(id: string) {
  const res = await fetch(`/api/admin/expenses/${id}/photo`, { headers: adminHeaders() })
  if (!res.ok) throw new ApiError('عکس خوانده نشد')
  return URL.createObjectURL(await res.blob())
}

export function adminDeleteExpense(id: string) {
  return request<{ ok: true }>(`/api/admin/expenses/${id}`, { method: 'DELETE', headers: adminHeaders() })
}

// —— The store (admin › انبار) ——

export type InventoryUnit = 'g' | 'ml' | 'pcs'

export type Ingredient = {
  id: string
  department?: Department
  name: string
  unit: InventoryUnit
  stock: number
  /** At or under this, it counts as running low. */
  lowAt: number
  low: boolean
  /** What placed, not yet served orders hold of it (it is still on the shelf). */
  reserved: number
  /** Made-up starting data, until the café counts it. */
  sample?: boolean
  /** What one unit (a gram, a millilitre, a piece) costs, in toman: the weighted average of its purchases. */
  unitCost?: number | null
  updatedAt: string
}

export type RecipeLine = { ingredientId: string; qty: number }

export type InventoryItem = {
  id: string
  department: Department
  name: string
  category: string
  lines: RecipeLine[]
  /** Servings the stock still makes; null without a recipe. */
  servings: number | null
}

export type StockMove = {
  id: string
  at: string
  ingredientId: string
  name: string
  unit: InventoryUnit
  change: number
  after: number
  reason: 'served' | 'returned' | 'received' | 'wasted' | 'counted'
  note?: string
  /** A purchase: what was paid for what came in, and the cost of one unit after it. */
  paid?: number
  unitCost?: number
}

export type InventoryView = {
  units: Record<InventoryUnit, string>
  ingredients: Ingredient[]
  items: InventoryItem[]
  moves: StockMove[]
}

export function fetchInventory() {
  return request<InventoryView>('/api/admin/inventory', { headers: adminHeaders() })
}

export function adminCreateIngredient(input: { name: string; unit: InventoryUnit; stock: number; lowAt: number; paid?: number }) {
  return request<InventoryView>('/api/admin/inventory/ingredients', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminUpdateIngredient(id: string, input: { name: string; unit: InventoryUnit; lowAt: number; unitCost?: number | null }) {
  return request<InventoryView>(`/api/admin/inventory/ingredients/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

/**
 * `add` what came in (negative: thrown away), or `count` what is on the shelf now. `paid` (toman, for all that came
 * in) moves the ingredient's cost to the weighted average and records the purchase as an expense.
 */
export function adminChangeStock(id: string, mode: 'add' | 'count', amount: number, note: string, paid?: number) {
  return request<InventoryView>(`/api/admin/inventory/ingredients/${id}/stock`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ mode, amount, note, ...(paid ? { paid } : {}) }),
  })
}

export function adminDeleteIngredient(id: string) {
  return request<InventoryView>(`/api/admin/inventory/ingredients/${id}`, { method: 'DELETE', headers: adminHeaders() })
}

export function adminSaveRecipe(menuId: string, lines: RecipeLine[]) {
  return request<InventoryView>(`/api/admin/inventory/recipes/${menuId}`, {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ lines }),
  })
}

/** One email's text as the staff edit it (admin › ایمیل‌ها). */
export type EmailTemplate = {
  kind: string
  label: string
  placeholders: string[]
  subject: string
  text: string
  /** The text message sent to members who signed up with a mobile number. */
  sms: string
  /** The product owner's original, for going back to it. */
  original: { subject: string; text: string; sms: string }
}

/** The emails' texts, and whether email is set up on the server. */
export function adminFetchEmailTemplates() {
  return request<{ templates: EmailTemplate[]; enabled: boolean; smsEnabled: boolean }>('/api/admin/email-templates', {
    headers: adminHeaders(),
  })
}

/** Saves one email's text; an empty subject or text goes back to the original. */
export function adminSaveEmailTemplate(kind: string, input: { subject: string; text: string; sms: string }) {
  return request<{ templates: EmailTemplate[]; enabled: boolean; smsEnabled: boolean }>(`/api/admin/email-templates/${kind}`, {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

/** Sends one email, with sample names, to `to`. */
export function adminSendTestEmail(kind: string, to: string) {
  return request<{ ok: boolean }>(`/api/admin/email-templates/${kind}/test`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ to }),
  })
}

export function fetchSkills() {
  return keep('skills', () =>
    request<{ skills: Skill[] }>('/api/skills'),
  )
}

function userHeaders() {
  return { 'x-user-token': getUserToken() }
}

export function fetchProfiles() {
  return keep('profiles', () =>
    request<{ profiles: SkillProfile[]; access: ProfileAccess }>('/api/profiles', {
      headers: userHeaders(),
    }),
  )
}

/** Everyone the games page lists: every member but me and those a block keeps apart from me. */
export type FunPerson = { userId: string; name: string; avatar: SkillAvatarData | null; skills: string[]; lastSeenAt: string | null }

export function fetchFunPeople() {
  // `computerId`: the computer to play against (server/bot.js), offered apart from the people.
  return keep('funPeople', () =>
    request<{ people: FunPerson[]; computerId?: string }>('/api/fun/people', { headers: userHeaders() }),
  )
}

/** A game waiting for my move, with a person (not the computer): shown as a card on the games page. */
export type FunTurn = {
  gameId: string
  kind: GameKind
  gameName: string
  peer: { id: string; name: string; avatar: SkillAvatarData | null; online: boolean }
  at: string
}

/** One row of the leaderboard: a member, their place and their XP. */
export type LeaderboardRow = {
  rank: number
  xp: number
  userId: string
  name: string
  avatar: SkillAvatarData | null
  me: boolean
}

/**
 * The ten members with the most XP, and where I stand (rank null while I have none). Kept: read once, and again
 * after a change in the chats (a game won gives XP) or a while in the background.
 */
export function fetchLeaderboard() {
  return keep('leaderboard', () =>
    request<{ top: LeaderboardRow[]; me: { rank: number | null; xp: number } }>('/api/leaderboard', {
      headers: userHeaders(),
    }),
  )
}

/** Kept like the chats list: a move anywhere (a live event, or my own) drops it and it is read again. */
export function fetchFunTurns() {
  return keep('funTurns', () => request<{ turns: FunTurn[] }>('/api/fun/turns', { headers: userHeaders() }))
}

export function fetchProposals() {
  return keep('proposals', () =>
    request<{ received: CollabProposal[]; sent: CollabProposal[] }>('/api/proposals', {
      headers: userHeaders(),
    }),
  )
}

export function sendProposal(payload: {
  toProfileId: string
  message: string
}) {
  return request<{ proposal: CollabProposal }>('/api/proposals', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function updateProposalStatus(id: string, status: CollabProposal['status']) {
  return request<{ proposal: CollabProposal }>(`/api/proposals/${id}`, {
    method: 'PATCH',
    headers: userHeaders(),
    body: JSON.stringify({ status }),
  })
}

export function updateProposalMessage(id: string, message: string) {
  return request<{ proposal: CollabProposal }>(`/api/proposals/${id}`, {
    method: 'PATCH',
    headers: userHeaders(),
    body: JSON.stringify({ message }),
  })
}

export function deleteProposal(id: string) {
  return request<{ ok: boolean }>(`/api/proposals/${id}`, {
    method: 'DELETE',
    headers: userHeaders(),
  })
}

export function fetchSocialThreads() {
  return keep('threads', () =>
    request<{
      threads: SocialThread[]
      unreadTotal: number
      dozTurnTotal?: number
      /** False once three chats are pinned: no more can be pinned until one is unpinned. */
      canPinMore?: boolean
    }>(
      '/api/social/threads',
      { headers: userHeaders() },
    ),
  )
}

export function pinSocialThread(peerId: string, pinned: boolean) {
  return request<{ pinned: boolean }>(`/api/social/threads/${peerId}/pin`, {
    method: 'PUT',
    headers: userHeaders(),
    body: JSON.stringify({ pinned }),
  })
}

export function muteSocialThread(peerId: string, muted: boolean) {
  return request<{ muted: boolean }>(`/api/social/threads/${peerId}/mute`, {
    method: 'PUT',
    headers: userHeaders(),
    body: JSON.stringify({ muted }),
  })
}

/** Deletes a chat: `me` takes it off my list and clears my copy of its history; `both` removes it for both. */
export function deleteSocialThread(peerId: string, scope: 'me' | 'both') {
  return request<{ ok: boolean }>(`/api/social/threads/${peerId}?scope=${scope}`, {
    method: 'DELETE',
    headers: userHeaders(),
  })
}

/** How many chats one page of the chat list holds. */
export const THREADS_PAGE_SIZE = 50

/**
 * One page of my chats as the chat list shows them: `count` of them from `offset`, only those whose person or
 * latest message matches `query` when there is one. The search runs on the server, over every chat.
 */
export function fetchSocialThreadsPage({ offset = 0, count = THREADS_PAGE_SIZE, query = '' } = {}) {
  const params = new URLSearchParams({ limit: String(count), offset: String(offset) })
  if (query) params.set('q', query)
  return request<{
    threads: SocialThread[]
    hasMore: boolean
    /** Every chat I have, matching the search or not. */
    chatCount: number
    unreadTotal: number
    canPinMore?: boolean
  }>(
    `/api/social/threads?${params}`,
    { headers: userHeaders() },
  )
}

/**
 * The chats list as the tab opens it (no search; the first `count` chats), kept: coming back to the tab reads
 * nothing (product owner, 2026-11-24). A live event or a change of my own in the chats drops it (CHAT_ANSWERS),
 * and the tab reads it again.
 */
export function fetchChatList(count = THREADS_PAGE_SIZE) {
  return keep('threadsList', () => fetchSocialThreadsPage({ count }))
}

/**
 * A chat: its newest page of messages (80), or the page just before the message `before`. The games and the
 * score cover the whole chat whichever page this is.
 */
export function fetchSocialThread(peerId: string, before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}` : ''
  return request<{
    peer: SocialPeer
    /** A block keeps us apart: 'me' when I blocked them, 'them' when they blocked me. The chat then shows nothing. */
    blocked?: 'me' | 'them' | null
    /** Chat messages (no games), oldest first. */
    messages: SocialMessage[]
    /** Older messages come before these. */
    hasMore: boolean
    /** Further-back messages that something on this page replies to. */
    replyTargets: SocialMessage[]
    /** The latest game message of each kind. */
    games: SocialMessage[]
    dozScore: { mine: number; theirs: number; draws: number }
    /** How far I have read, and how far the other person has: the time of the newest message each has seen. */
    readAt: string | null
    peerReadAt: string | null
  }>(`/api/social/threads/${peerId}${query}`, { headers: userHeaders() })
}

/** A message a search inside a chat found: enough for its row in the results. */
export type ChatSearchHit = {
  id: string
  fromUserId: string
  createdAt: string
  type: 'text' | 'file'
  text?: string
  file?: { name: string }
}

/**
 * The messages in the chat with `peerId` whose text (or file name) holds `query`, newest first, at most 50.
 * Never kept: neither here nor by the browser (product owner, 2026-11-24), so it is always what the chat holds now.
 */
export function searchSocialThread(peerId: string, query: string, signal?: AbortSignal) {
  return request<{ messages: ChatSearchHit[] }>(
    `/api/social/threads/${peerId}/search?${new URLSearchParams({ q: query })}`,
    { headers: userHeaders(), cache: 'no-store', signal },
  )
}

/** Reports that everything the other person sent up to `messageId` has been on my screen. */
export function markThreadRead(peerId: string, messageId: string) {
  return request<{ readAt: string | null }>(`/api/social/threads/${peerId}/read`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify({ messageId }),
  })
}

/** Sets my reaction on a message (one of the six), or removes it with `null`. */
export function reactToMessage(peerId: string, messageId: string, emoji: string | null) {
  return request<{ message: SocialMessage }>(
    `/api/social/threads/${peerId}/messages/${messageId}/reaction`,
    { method: 'PUT', headers: userHeaders(), body: JSON.stringify({ emoji }) },
  )
}

export function editSocialMessage(peerId: string, messageId: string, text: string) {
  return request<{ message: SocialMessage }>(
    `/api/social/threads/${peerId}/messages/${messageId}`,
    { method: 'PATCH', headers: userHeaders(), body: JSON.stringify({ text }) },
  )
}

export function deleteSocialMessage(peerId: string, messageId: string) {
  return request<{ ok: boolean }>(`/api/social/threads/${peerId}/messages/${messageId}`, {
    method: 'DELETE',
    headers: userHeaders(),
  })
}

/** What the page knows about a photo or video it is about to send (see chatMedia.ts). */
export type MediaUpload = { blob: Blob; width?: number; height?: number; duration?: number }

/**
 * Sends a photo or video into the chat with `peerId`. The body is the file itself; `onProgress` hears how much
 * of it has gone (0 to 1). XMLHttpRequest, not fetch: only it reports upload progress.
 */
export function sendSocialMedia(
  peerId: string,
  upload: MediaUpload,
  replyToId: string | undefined,
  onProgress: (part: number) => void,
) {
  forgetAnswers(...answersTouchedBy(`/api/social/threads/${peerId}/messages`))
  const query = new URLSearchParams()
  if (upload.width) query.set('w', String(Math.round(upload.width)))
  if (upload.height) query.set('h', String(Math.round(upload.height)))
  if (upload.duration) query.set('d', String(Math.round(upload.duration)))
  if (replyToId) query.set('replyToId', replyToId)
  return new Promise<{ message: SocialMessage }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/social/threads/${peerId}/media?${query}`)
    xhr.setRequestHeader('x-user-token', getUserToken())
    xhr.setRequestHeader('Content-Type', upload.blob.type || 'application/octet-stream')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      noteServerBuild(xhr.getResponseHeader('X-App-Build'), xhr.getResponseHeader('X-App-Version'))
      let data: { message?: SocialMessage; error?: string; code?: string } = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // Not JSON: a proxy's or the server's own error page (413 when the file is over the limit).
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.message) return resolve({ message: data.message })
      const fallback = xhr.status === 413 ? 'فایل بیش از حد بزرگ است' : 'ارسال فایل ناموفق بود'
      reject(new ApiError(data.error || fallback, data.code))
    }
    xhr.onerror = () => reject(new ApiError('ارتباط با سرور قطع شد؛ فایل فرستاده نشد'))
    xhr.send(upload.blob)
  })
}

// —— Blocking and reporting ——

export type BlockedPerson = { id: string; name: string; avatar: SkillAvatarData | null; at: string }

export function fetchBlocked() {
  return request<{ blocked: BlockedPerson[] }>('/api/social/blocks', { headers: userHeaders() })
}

export function blockUser(userId: string) {
  forgetAnswers(...CHAT_ANSWERS, 'profiles', 'funPeople')
  return request<{ blocked: BlockedPerson[] }>('/api/social/blocks', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify({ userId }),
  })
}

export function unblockUser(userId: string) {
  forgetAnswers(...CHAT_ANSWERS, 'profiles', 'funPeople')
  return request<{ blocked: BlockedPerson[] }>(`/api/social/blocks/${userId}`, {
    method: 'DELETE',
    headers: userHeaders(),
  })
}

export const REPORT_REASONS: { key: string; label: string }[] = [
  { key: 'harassment', label: 'مزاحمت یا توهین' },
  { key: 'spam', label: 'هرزنامه یا تبلیغ' },
  { key: 'inappropriate', label: 'محتوای نامناسب' },
  { key: 'scam', label: 'کلاهبرداری' },
  { key: 'fake', label: 'حساب جعلی' },
  { key: 'other', label: 'دلیل دیگر' },
]

export function reportUser(input: { userId: string; reason: string; details: string; messageId?: string; block: boolean }) {
  if (input.block) forgetAnswers(...CHAT_ANSWERS, 'profiles', 'funPeople')
  return request<{ ok: boolean; blocked: BlockedPerson[] }>('/api/social/reports', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(input),
  })
}

export type MemberReport = {
  id: string
  fromUserId: string
  fromName: string
  aboutUserId: string
  aboutName: string
  aboutContact: string
  /** How many reports this member has received in all. */
  aboutCount: number
  reason: string
  reasonLabel: string
  details: string
  message: { id: string; type: string; text: string; createdAt: string; attachment?: string } | null
  status: 'new' | 'reviewed'
  staffNote?: string
  createdAt: string
}

export function adminFetchReports() {
  return request<{ reports: MemberReport[] }>('/api/admin/reports', { headers: adminHeaders() })
}

export function adminUpdateReport(id: string, status: 'new' | 'reviewed', staffNote?: string) {
  return request<{ report: MemberReport }>(`/api/admin/reports/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ status, staffNote }),
  })
}

/** Sends a document into the chat, with its name; `onProgress` hears how much has gone (0 to 1). */
export function sendSocialFile(
  peerId: string,
  file: File,
  replyToId: string | undefined,
  onProgress: (part: number) => void,
) {
  forgetAnswers(...answersTouchedBy(`/api/social/threads/${peerId}/messages`))
  const query = new URLSearchParams({ name: file.name })
  if (replyToId) query.set('replyToId', replyToId)
  return new Promise<{ message: SocialMessage }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/social/threads/${peerId}/file?${query}`)
    xhr.setRequestHeader('x-user-token', getUserToken())
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      let data: { message?: SocialMessage; error?: string; code?: string } = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // Not JSON: the server's own error page (413 when the file is over the limit).
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.message) return resolve({ message: data.message })
      reject(new ApiError(data.error || (xhr.status === 413 ? 'فایل حداکثر ۲۵ مگابایت می‌تواند باشد' : 'ارسال فایل ناموفق بود'), data.code))
    }
    xhr.onerror = () => reject(new ApiError('ارتباط با سرور قطع شد؛ فایل فرستاده نشد'))
    xhr.send(file)
  })
}

/** Sends a voice message: the recording, its length in seconds and its waveform (heights 0–1). */
export async function sendSocialVoice(
  peerId: string,
  voice: { blob: Blob; duration: number; bars: number[] },
  replyToId?: string,
) {
  forgetAnswers(...answersTouchedBy(`/api/social/threads/${peerId}/messages`))
  const query = new URLSearchParams({
    d: voice.duration.toFixed(1),
    b: voice.bars.map((v) => Math.round(v * 99)).join(','),
  })
  if (replyToId) query.set('replyToId', replyToId)
  const res = await fetch(`/api/social/threads/${peerId}/voice?${query}`, {
    method: 'POST',
    headers: { ...userHeaders(), 'Content-Type': voice.blob.type || 'application/octet-stream' },
    body: voice.blob,
  })
  noteServerBuild(res.headers.get('X-App-Build'), res.headers.get('X-App-Version'))
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || 'ارسال پیام صوتی ناموفق بود', data.code)
  return data as { message: SocialMessage }
}

/**
 * A photo's or video's file as an address the page can show (an object URL), fetched once per page load with
 * the member's token; the files are private to the chat, so a plain <img src> to the server cannot fetch them.
 * Forgotten when the member signs in or out.
 */
const mediaUrls = new Map<string, Promise<string>>()

export function fetchMediaUrl(id: string) {
  let url = mediaUrls.get(id)
  if (!url) {
    url = fetch(`/api/media/${encodeURIComponent(id)}`, { headers: userHeaders() }).then(async (res) => {
      if (!res.ok) throw new ApiError(res.status === 404 ? 'این فایل دیگر در دسترس نیست' : 'بارگیری فایل ناموفق بود')
      return URL.createObjectURL(await res.blob())
    })
    // A failed load is not kept, so the next look tries again.
    url.catch(() => mediaUrls.delete(id))
    mediaUrls.set(id, url)
  }
  return url
}

/** A member's profile photo as an address the page can show, fetched once with my token (as chat files are). */
export function fetchAvatarUrl(id: string) {
  const key = `avatar:${id}`
  let url = mediaUrls.get(key)
  if (!url) {
    url = fetch(`/api/avatars/${encodeURIComponent(id)}`, { headers: userHeaders() }).then(async (res) => {
      if (!res.ok) throw new ApiError('عکس پیدا نشد')
      return URL.createObjectURL(await res.blob())
    })
    url.catch(() => mediaUrls.delete(key))
    mediaUrls.set(key, url)
  }
  return url
}

/** Sets my profile photo (a square JPEG made by the round cropper, ImageCrop.tsx). */
export async function uploadProfilePhoto(photo: Blob) {
  forgetAnswers(...answersTouchedBy('/api/me'))
  const res = await fetch('/api/me/photo', {
    method: 'PUT',
    headers: { ...userHeaders(), 'Content-Type': photo.type || 'image/jpeg' },
    body: photo,
  })
  noteServerBuild(res.headers.get('X-App-Build'), res.headers.get('X-App-Version'))
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || 'ذخیره عکس ناموفق بود', data.code)
  const user = (data as { user: User }).user
  if (user.avatar?.photo) mediaUrls.set(`avatar:${user.avatar.photo}`, Promise.resolve(URL.createObjectURL(photo)))
  return { user }
}

/** A mission as a member sees it, with what they sent for it last (null: nothing yet). */
export type MemberMission = {
  id: string
  title: string
  description: string
  createdAt: string
  mine: {
    status: 'pending' | 'approved' | 'rejected'
    createdAt: string
    reviewedAt: string | null
    reason: string | null
    xpGiven: number | null
  } | null
}

/**
 * A one-player game's score (balance: ms; tightrope: cm; holes: levels cleared): the server keeps it if it is my
 * best; the answer is me as I now am.
 */
export async function saveSoloBest(game: SoloGameKind, score: number) {
  const answer = await request<{ user: User }>('/api/me/solo-best', {
    method: 'PUT',
    headers: userHeaders(),
    body: JSON.stringify({ game, score: Math.round(score) }),
  })
  kept.set('me', answer)
  return answer.user
}

/** How hard the computer plays against me (easy, medium, hard); the answer is me as I now am, kept as such. */
export async function setBotLevel(level: BotLevel) {
  const answer = await request<{ user: User }>('/api/me/bot-level', {
    method: 'PUT',
    headers: userHeaders(),
    body: JSON.stringify({ level }),
  })
  kept.set('me', answer)
  return answer.user
}

/** Kept: the tab reads it once; sending a screenshot puts the server's new answer in its place (below). */
export function fetchMissions() {
  return keep('missions', () => request<{ missions: MemberMission[] }>('/api/missions', { headers: userHeaders() }))
}

/** Sends the screenshot that shows a mission done (already shrunk to a JPEG); answers with the missions again. */
export async function submitMission(missionId: string, screenshot: Blob) {
  const res = await fetch(`/api/missions/${missionId}/submit`, {
    method: 'POST',
    headers: { ...userHeaders(), 'Content-Type': screenshot.type || 'image/jpeg' },
    body: screenshot,
  })
  noteServerBuild(res.headers.get('X-App-Build'), res.headers.get('X-App-Version'))
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || 'فرستادن تصویر ناموفق بود', data.code)
  // The answer is the missions as they now are: kept in place of the old list, so the tab need not read it.
  forgetAnswers('missions')
  kept.set('missions', data)
  return data as { missions: MemberMission[] }
}

export function removeProfilePhoto() {
  return request<{ user: User }>('/api/me/photo', { method: 'DELETE', headers: userHeaders() })
}

/** The file I just sent is already here: its bubble shows it without fetching it back. */
export function rememberMediaUrl(id: string, blob: Blob) {
  mediaUrls.set(id, Promise.resolve(URL.createObjectURL(blob)))
}

window.addEventListener(AUTH_CHANGED_EVENT, () => {
  for (const url of mediaUrls.values()) url.then((u) => URL.revokeObjectURL(u)).catch(() => {})
  mediaUrls.clear()
})

export function sendSocialMessage(peerId: string, text: string, replyToId?: string) {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/messages`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify({ text, replyToId }),
  })
}

export function inviteDozGame(peerId: string, index: number) {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/doz`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify({ index }),
  })
}

/** Starts snakes and ladders with someone (or hands back the game already running between the two). */
export function startLadders(peerId: string) {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/ladders`, {
    method: 'POST',
    headers: userHeaders(),
  })
}

/** Asks the server to throw the die for my turn. */
/**
 * Starts four in a row, rock-paper-scissors, dots and boxes, sumo or football (or hands back the one running
 * between the two).
 */
export function startGame(peerId: string, kind: 'connect4' | 'rps' | 'dots' | 'sumo' | 'soccer' | 'pool' | 'battle' | 'tanks' | 'backgammon' | 'chess' | 'checkers' | 'siege') {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/games/${kind}`, {
    method: 'POST',
    headers: userHeaders(),
  })
}

/** One move in one of those games: `{ column }`, `{ choice }`, `{ line }`, a shot `{ piece, x, y }` or a strike `{ x, y }`. */
export function moveGame(peerId: string, kind: 'connect4' | 'rps' | 'dots' | 'soccer' | 'pool' | 'tanks' | 'backgammon' | 'chess' | 'checkers' | 'siege', gameId: string, move: Record<string, unknown>) {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/games/${kind}/${gameId}/move`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(move),
  })
}

export function rollLadders(peerId: string, gameId: string) {
  return request<{ message: SocialMessage }>(`/api/social/threads/${peerId}/ladders/${gameId}/roll`, {
    method: 'POST',
    headers: userHeaders(),
  })
}

export function respondDozGame(peerId: string, gameId: string, status: 'accepted' | 'declined') {
  return request<{ message: SocialMessage }>(
    `/api/social/threads/${peerId}/doz/${gameId}/respond`,
    {
      method: 'POST',
      headers: userHeaders(),
      body: JSON.stringify({ status }),
    },
  )
}

export function moveDozGame(peerId: string, gameId: string, index: number) {
  return request<{ message: SocialMessage }>(
    `/api/social/threads/${peerId}/doz/${gameId}/move`,
    {
      method: 'POST',
      headers: userHeaders(),
      body: JSON.stringify({ index }),
    },
  )
}

export function fetchProjects() {
  return keep('projects', () =>
    request<{
      mine: Project[]
      invited: ProjectInviteView[]
      joined: Project[]
      open: Project[]
      incomingRequests: IncomingJoinRequestView[]
      seatCount: number
    }>('/api/projects', { headers: userHeaders() }),
  )
}

export function createProject(payload: {
  title: string
  description: string
  neededSkills: string[]
}) {
  return request<{ project: Project }>('/api/projects', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function inviteToProject(
  projectId: string,
  payload: { toProfileId: string; message?: string; meetAt: string },
) {
  return request<{ invite: ProjectInvite; project: Project }>(`/api/projects/${projectId}/invite`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function requestJoinProject(projectId: string, payload: { message: string }) {
  return request<{
    joinRequest: Pick<ProjectJoinRequest, 'id' | 'status' | 'message' | 'createdAt'>
    projectId: string
  }>(`/api/projects/${projectId}/join-request`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function respondProjectInvite(
  projectId: string,
  inviteId: string,
  status: 'accepted' | 'declined',
) {
  return request<{ invite: ProjectInvite; project: Project }>(
    `/api/projects/${projectId}/invites/${inviteId}`,
    {
      method: 'PATCH',
      headers: userHeaders(),
      body: JSON.stringify({ status }),
    },
  )
}

export function respondJoinRequest(
  projectId: string,
  requestId: string,
  status: 'accepted' | 'declined',
) {
  return request<{ joinRequest: ProjectJoinRequest; project: Project }>(
    `/api/projects/${projectId}/join-requests/${requestId}`,
    {
      method: 'PATCH',
      headers: userHeaders(),
      body: JSON.stringify({ status }),
    },
  )
}

/** A sign-in or registration waiting for a one-time code. */
export type AuthChallenge = {
  pendingId: string
  channel: 'sms' | 'email'
  /** Where the code went, mostly hidden. */
  to: string
  codeLength: number
  resendInSeconds: number
}

/**
 * Signs up: either the account straight away, or, when the contact can be confirmed, the step that waits for
 * the code (`verify`); then verifyAuthCode finishes it.
 */
/** `inviteCode`: optional, the code of the member who invited them (they get the invite's XP). */
export function registerUser(payload: { name: string; contact: string; password: string; inviteCode?: string }) {
  return request<{ user: User; token: string } | { verify: AuthChallenge }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function requestAccountCode(contact: string, purpose: 'sms' | 'reset') {
  return request<{ verify: AuthChallenge }>(purpose === 'reset' ? '/api/auth/reset' : '/api/auth/login/sms', {
    method: 'POST',
    body: JSON.stringify({ contact }),
  })
}

export function verifyAuthCode(purpose: 'login' | 'register' | 'reset', pendingId: string, code: string, newPassword?: string) {
  return request<{ user: User; token: string }>('/api/auth/' + purpose + '/verify', {
    method: 'POST',
    body: JSON.stringify({ pendingId, code, newPassword }),
  })
}

export function resendAuthCode(purpose: 'login' | 'register' | 'reset', pendingId: string) {
  return request<{ verify: AuthChallenge }>('/api/auth/' + purpose + '/resend', {
    method: 'POST',
    body: JSON.stringify({ pendingId }),
  })
}

export function loginUser(payload: { contact: string; password: string }) {
  return request<{ user: User; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchMe() {
  return keep('me', () =>
    request<{ user: User }>('/api/auth/me', {
      headers: { 'x-user-token': getUserToken() },
    }),
  )
}

export function updateMe(payload: {
  name?: string
  contact?: string
  password?: string
  smsNotifications?: boolean
}) {
  return request<{ user: User }>('/api/me', {
    method: 'PATCH',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function fetchMyProfiles() {
  return keep('myProfiles', () =>
    request<{ user: User; profiles: SkillProfile[] }>('/api/me/profiles', {
      headers: userHeaders(),
    }),
  )
}

export function addMySkill(payload: { skillId: string; answers: Record<string, string> }) {
  return request<{ user: User; profile: SkillProfile }>('/api/me/profiles', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function updateMySkill(
  id: string,
  payload: { answers: Record<string, string> },
) {
  return request<{ user: User; profile: SkillProfile }>(`/api/me/profiles/${id}`, {
    method: 'PATCH',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

export function deleteMySkill(id: string) {
  return request<{ ok: boolean; user: User }>(`/api/me/profiles/${id}`, {
    method: 'DELETE',
    headers: userHeaders(),
  })
}

export async function deleteMyAccount() {
  const result = await request<{ ok: boolean }>('/api/me', {
    method: 'DELETE',
    headers: userHeaders(),
  })
  clearUserToken()
  return result
}

export async function logoutUser() {
  try {
    await request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      headers: { 'x-user-token': getUserToken() },
    })
  } finally {
    clearUserToken()
  }
}

/**
 * Places an order. A signed-in member's token goes with it, so the order lands on their account and profile;
 * without one the order is anonymous and only the staff see it.
 */
/** Checks a discount code against a cart; rejects with the reason when the code cannot be used. */
/** Checks a code against the cart. `orderId`: the order being changed, whose own use of the code is not counted. */
export function checkDiscountCode(code: string, items: { id: string; qty: number }[], orderId?: string) {
  return request<{ discount: AppliedDiscount }>('/api/discounts/check', {
    method: 'POST',
    body: JSON.stringify({ code, items, ...(orderId ? { orderId } : {}) }),
  })
}

/**
 * A customer's change to their own order. `discountCode`: left out keeps the order's discount, '' removes its
 * code, another code replaces it.
 */
export type OwnOrderChange = { items: { id: string; qty: number }[]; note?: string; discountCode?: string }

export function placeOrder(payload: {
  recommendationToken?: string
  seat: number | null
  items: { id: string; qty: number }[]
  note?: string
  discountCode?: string
  /** Required without an account: the name the staff see on the order. */
  guestName?: string
}) {
  const token = getUserToken()
  // `guestToken` comes back only for an order placed without an account: the secret this device keeps for it.
  return request<{ order: Order; guestToken: string | null }>('/api/orders', {
    method: 'POST',
    headers: token ? { 'x-user-token': token } : {},
    body: JSON.stringify(payload),
  })
}

/** The guest orders this device placed, newest first, with their current status. */
export function fetchGuestOrders(tokens: string[]) {
  return request<{ orders: Order[] }>('/api/guest/orders', {
    method: 'POST',
    body: JSON.stringify({ tokens }),
  })
}

/** Moves the guest orders this device placed to the signed-in member's account. */
export function claimGuestOrders(tokens: string[]) {
  return request<{ claimed: number }>('/api/me/orders/claim', {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify({ tokens }),
  })
}

/** Changes one of the signed-in member's own orders; refused once the staff have accepted it. */
export function updateMyOrder(id: string, payload: OwnOrderChange) {
  return request<{ order: Order }>(`/api/me/orders/${id}`, {
    method: 'PATCH',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

/** Deletes one of the signed-in member's own orders; refused once the staff have accepted it. */
export function deleteMyOrder(id: string) {
  return request<{ ok: boolean }>(`/api/me/orders/${id}`, { method: 'DELETE', headers: userHeaders() })
}

/** Deletes a guest order; refused once the staff have accepted it. */
export function deleteGuestOrder(ref: { id: string; token: string }) {
  return request<{ ok: boolean }>(`/api/guest/orders/${ref.id}`, {
    method: 'DELETE',
    headers: { 'x-order-token': ref.token },
  })
}

/** Changes a guest order; refused once the staff have accepted it. */
export function updateGuestOrder(
  ref: { id: string; token: string },
  payload: OwnOrderChange,
) {
  return request<{ order: Order }>(`/api/guest/orders/${ref.id}`, {
    method: 'PATCH',
    headers: { 'x-order-token': ref.token },
    body: JSON.stringify(payload),
  })
}

export function fetchMyOrders({ fresh = false } = {}) {
  if (fresh) kept.delete('myOrders')
  return keep('myOrders', () =>
    request<{ orders: Order[] }>('/api/me/orders', {
      headers: userHeaders(),
    }),
  )
}

/** A guest's stars and comment on an order of theirs that has been served. */
export function reviewGuestOrder(ref: { id: string; token: string }, payload: { rating: number; review?: string }) {
  return request<{ order: Order }>(`/api/guest/orders/${ref.id}/review`, {
    method: 'POST',
    headers: { 'x-order-token': ref.token },
    body: JSON.stringify(payload),
  })
}

export function reviewMyOrder(id: string, payload: { rating: number; review?: string }) {
  return request<{ order: Order }>(`/api/me/orders/${id}/review`, {
    method: 'POST',
    headers: userHeaders(),
    body: JSON.stringify(payload),
  })
}

// —— Staff accounts and roles (admin) ——

export type StaffRole = 'owner' | 'manager' | 'barista' | 'storekeeper' | 'community' | 'accountant' | 'food_manager' | 'cook'

export type StaffAccess = { department: Department | 'all'; days: 0 | 1 | 7 | 30; permissions: string[] }
export type StaffMember = {
  access: StaffAccess | null
  id: string
  username: string
  name: string
  role: StaffRole
  roleLabel: string
  active: boolean
  /** False for an account made before sign-in per person, until the owner sets its password. */
  loginEnabled: boolean
  lastLoginAt: string | null
  createdAt: string | null
  /** Only for those whose role shows salaries. */
  salary?: number
}

export type AdminSession = { staff: StaffMember; permissions: string[] }

export function adminLogin(username: string, password: string) {
  return request<AdminSession & { token: string }>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
}

export function adminMe() {
  return request<AdminSession>('/api/admin/me', { headers: adminHeaders() })
}

export function adminLogout() {
  return request<{ ok: boolean }>('/api/admin/logout', { method: 'POST', headers: adminHeaders() })
}

export type RoleOption = { access: StaffAccess | null; id: StaffRole; label: string; permissions: string[] }

export function adminFetchStaff() {
  return request<{ staff: StaffMember[]; roles: RoleOption[]; configurable: string[]; requires: Record<string,string> }>('/api/admin/staff', { headers: adminHeaders() })
}

export function adminCreateStaff(input: { access?: StaffAccess; name: string; username: string; role: StaffRole; password: string }) {
  return request<{ staff: StaffMember }>('/api/admin/staff', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminUpdateStaff(
  id: string,
  patch: Partial<{ access: StaffAccess; name: string; role: StaffRole; active: boolean; password: string }>,
) {
  return request<{ staff: StaffMember }>(`/api/admin/staff/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(patch),
  })
}

export type StaffLogEntry = {
  id: string
  at: string
  staffId: string
  name: string
  role: string
  roleLabel: string
  action: string
  detail: string
}

/** A mission as the staff see it, with how many submissions wait and how many were approved. */
export type StaffMission = {
  id: string
  title: string
  description: string
  active: boolean
  createdAt: string
  pending: number
  approved: number
}

/** A member's screenshot for a mission, as the staff see it. */
export type MissionSubmission = {
  id: string
  missionId: string
  missionTitle: string
  userId: string
  memberName: string
  memberContact: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  reviewedAt: string | null
  reviewedBy: string | null
  reason: string | null
  xpGiven: number | null
}

export function adminFetchMissions() {
  return request<{ missions: StaffMission[]; points: number }>('/api/admin/missions', { headers: adminHeaders() })
}

export function adminCreateMission(input: { title: string; description: string }) {
  return request<{ mission: StaffMission }>('/api/admin/missions', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminUpdateMission(id: string, change: Partial<{ title: string; description: string; active: boolean }>) {
  return request<{ mission: StaffMission }>(`/api/admin/missions/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(change),
  })
}

export function adminDeleteMission(id: string) {
  return request<{ ok: boolean }>(`/api/admin/missions/${id}`, { method: 'DELETE', headers: adminHeaders() })
}

export function adminFetchSubmissions() {
  return request<{ submissions: MissionSubmission[] }>('/api/admin/missions/submissions', { headers: adminHeaders() })
}

export function adminReviewSubmission(id: string, decision: 'approve' | 'reject', reason = '') {
  return request<{ submission: MissionSubmission }>(`/api/admin/missions/submissions/${id}/review`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ decision, reason }),
  })
}

/** A submission's screenshot as a local address to show (the staff's sign-in rides on the request). */
export async function adminSubmissionPhotoUrl(id: string) {
  const res = await fetch(`/api/admin/missions/submissions/${id}/photo`, { headers: adminHeaders() })
  if (!res.ok) throw new ApiError('تصویر باز نشد')
  return URL.createObjectURL(await res.blob())
}

/** An activity that earns XP, and what the owner set it to be worth. */
export type XpActivity = { key: string; label: string; description: string; points: number }

export function adminFetchXpRules() {
  return request<{ activities: XpActivity[] }>('/api/admin/xp-rules', { headers: adminHeaders() })
}

/** Sets what activities are worth: `{ invite: 20 }`; only those sent change. */
export function adminSaveXpRules(rules: Record<string, number>) {
  return request<{ ok: boolean; points: Record<string, number> }>('/api/admin/xp-rules', {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify({ rules }),
  })
}

/** One device a staff member is signed in on, as the owner sees it. */
export type StaffSession = {
  id: string
  device: string
  ip: string
  createdAt: string | null
  lastSeenAt: string | null
  online: boolean
  /** The device the owner is looking from. */
  current: boolean
}

export type StaffWithSessions = StaffMember & { online: boolean; lastSeenAt: string | null; sessions: StaffSession[] }

export function adminFetchStaffSessions() {
  return request<{ staff: StaffWithSessions[] }>('/api/admin/staff/sessions', { headers: adminHeaders() })
}

/** Ends one session (`sessionId`), or all of a staff member's (the owner's own keeps this device). */
export function adminCloseStaffSessions(staffId: string, sessionId?: string) {
  const path = `/api/admin/staff/${staffId}/sessions${sessionId ? `/${sessionId}` : ''}`
  return request<{ ok?: boolean; closed?: number }>(path, { method: 'DELETE', headers: adminHeaders() })
}

export function adminFetchAudit() {
  return request<{ entries: StaffLogEntry[] }>('/api/admin/audit', { headers: adminHeaders() })
}

let adminDepartment: Department | null = null

export function setAdminDepartment(department: Department | null) {
  adminDepartment = department
}

function adminHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'x-admin-token': getAdminToken() }
  if (adminDepartment) headers['x-planb-department'] = adminDepartment
  return headers
}

/** Staff: customer feature switches, the address allow-list, and members with their subscription. */
export type AccessSettings = {
  flags: { clubSubscription: boolean; skillsProjects: boolean; christmasTheme: boolean }
  ipWhitelist: string[]
  members: { id: string; name: string; contact: string; clubUntil: string | null; always: boolean; active: boolean }[]
  /** The address this request reached the server from, to add the cafe's own without looking it up. */
  yourIp: string
}

export function adminFetchAccess() {
  return request<AccessSettings>('/api/admin/access', { headers: adminHeaders() })
}

export function adminUpdateAccess(patch: Partial<AccessSettings['flags']> & { ipWhitelist?: string[] }) {
  return request<AccessSettings>('/api/admin/access', {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(patch),
  })
}

/** Gives a member one more month of planB club, or (with `grant` false) takes their subscription away. */
export function adminSetClub(userId: string, grant: boolean) {
  return request<AccessSettings>(`/api/admin/users/${userId}/club`, {
    method: grant ? 'POST' : 'DELETE',
    headers: adminHeaders(),
  })
}

export type CampaignInput = {
  title: string
  code: string
  type: 'percent' | 'amount'
  value: number
  maxUses: number | null
}

/** `?limit=&offset=` for one page of an admin list, or nothing for the whole list. */
export type ListRange = { offset: number; count: number }
function rangeQuery(range?: ListRange) {
  return range ? `limit=${range.count}&offset=${range.offset}` : ''
}

export function adminFetchCampaigns(range?: ListRange) {
  return request<{ campaigns: Campaign[]; hasMore?: boolean }>(`/api/admin/campaigns?${rangeQuery(range)}`, {
    headers: adminHeaders(),
  })
}

export function adminCreateCampaign(input: CampaignInput) {
  return request<{ campaign: Campaign }>('/api/admin/campaigns', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminUpdateCampaign(id: string, input: CampaignInput) {
  return request<{ campaign: Campaign }>(`/api/admin/campaigns/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(input),
  })
}

export function adminDeleteCampaign(id: string) {
  return request<{ ok: boolean }>(`/api/admin/campaigns/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  })
}

/** One customer's rating of an order, as the staff's feedback list shows it. */
export type FeedbackEntry = {
  orderId: string
  rating: number
  review: string
  reviewedAt: string
  customerName: string | null
  member: boolean
  seat: number | null
  items: { name: string; qty: number }[]
  total: number
  orderedAt: string
}
export type FeedbackSummary = { count: number; average: number | null; byStars: Record<1 | 2 | 3 | 4 | 5, number>; withComment: number }

/** The customers' feedback, newest first, a page at a time: all, 'low' (one or two stars), 'comment', or a star count. */
export function fetchFeedback(stars: string, range: ListRange) {
  const q = new URLSearchParams({ limit: String(range.count), offset: String(range.offset) })
  if (stars) q.set('stars', stars)
  return request<{ summary: FeedbackSummary; feedback: FeedbackEntry[]; hasMore: boolean }>(`/api/admin/feedback?${q}`, {
    headers: adminHeaders(),
  })
}

export function fetchOrders(
  params: { day?: string; status?: OrderStatus | 'all'; search?: string; paymentType?: PaymentType | 'unrecorded' | '' } = {},
  range?: ListRange,
) {
  const q = new URLSearchParams()
  if (params.search) q.set('search', params.search)
  if (params.day) q.set('day', params.day)
  if (params.paymentType) q.set('paymentType', params.paymentType)
  if (params.status) q.set('status', params.status)
  if (range) {
    q.set('limit', String(range.count))
    q.set('offset', String(range.offset))
  }
  return request<{ orders: Order[]; hasMore?: boolean; counts?: Record<OrderStatus | 'all', number> }>(`/api/admin/orders?${q}`, {
    headers: adminHeaders(),
  })
}

export function updateOrderStatus(id: string, status: OrderStatus) {
  return request<{ order: Order }>(`/api/admin/orders/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ status }),
  })
}

/** A discount the staff give: a whole percentage (1–100) or a toman amount. */
export type StaffDiscount = { type: 'percent' | 'amount'; value: number }

/**
 * The staff change an order that is new or being prepared: its items and note, and its discount (left out:
 * kept; null: removed; terms: replaced by the staff's).
 */
/** The staff place an order from the panel: its items, and optionally the customer's name, a seat, a note, a discount. */
export function createStaffOrder(payload: {
  items: { id: string; qty: number }[]
  note: string
  customerName: string
  seat: number | null
  discount?: StaffDiscount
}) {
  return request<{ order: Order }>('/api/admin/orders', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  })
}

export function updateOrderContents(
  id: string,
  payload: { items: { id: string; qty: number }[]; note: string; discount?: StaffDiscount | null },
) {
  return request<{ order: Order }>(`/api/admin/orders/${id}/contents`, {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  })
}

/** The staff add or change their own note on an order, separate from the customer's note. */
export function updateOrderNote(id: string, note: string) {
  return request<{ order: Order }>(`/api/admin/orders/${id}/note`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ note }),
  })
}

/** The staff change how an order was paid: pos (default), cash (????), or card (???? ?? ????). */
export function updateOrderPayment(id: string, paymentType: PaymentType) {
  return request<{ order: Order }>(`/api/admin/orders/${id}/payment`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ paymentType }),
  })
}

export function fetchAccounting(date?: string) {
  return request<Accounting>('/api/admin/accounting' + (date ? '?date=' + encodeURIComponent(date) : ''), {
    headers: adminHeaders(),
  })
}

/** The owner clears the sales figures: every order goes (the server keeps a copy). Answers how many went. */
export function resetSalesStats() {
  return request<{ removed: number }>('/api/admin/accounting/reset', {
    method: 'POST',
    headers: adminHeaders(),
  })
}

export function updateStaffSalary(id: string, salary: number) {
  return request<{ staff: { id: string; salary: number } }>(`/api/admin/staff/${id}/salary`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ salary }),
  })
}

export function updateSeatCount(seatCount: number) {
  return request<{ seatCount: number }>('/api/admin/config', {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify({ seatCount }),
  })
}

export function adminFetchProfiles(range?: ListRange) {
  return request<{ profiles: SkillProfile[]; hasMore?: boolean }>(`/api/admin/profiles?${rangeQuery(range)}`, {
    headers: adminHeaders(),
  })
}

export function adminUpdateProfile(
  id: string,
  payload: Partial<Pick<SkillProfile, 'name' | 'contact' | 'skillName' | 'answers' | 'approved'>>,
) {
  return request<{ profile: SkillProfile }>(`/api/admin/profiles/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  })
}

export function adminDeleteProfile(id: string) {
  return request<{ ok: boolean }>(`/api/admin/profiles/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  })
}

export function adminFetchProjects() {
  return request<{ projects: Project[] }>('/api/admin/projects', {
    headers: adminHeaders(),
  })
}

export function adminUpdateProject(
  id: string,
  payload: Partial<Pick<Project, 'title' | 'description' | 'neededSkills' | 'approved' | 'status'>>,
) {
  return request<{ project: Project }>(`/api/admin/projects/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  })
}

export function adminDeleteProject(id: string) {
  return request<{ ok: boolean }>(`/api/admin/projects/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  })
}

export function adminInviteToProject(
  projectId: string,
  payload: { toProfileId: string; message?: string },
) {
  return request<{ invite: ProjectInvite; project: Project }>(
    `/api/admin/projects/${projectId}/invite`,
    {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    },
  )
}

export function adminFetchInvites(range?: ListRange) {
  return request<{ invites: AdminInviteRow[]; hasMore?: boolean }>(`/api/admin/invites?${rangeQuery(range)}`, {
    headers: adminHeaders(),
  })
}

export function adminUpdateInvite(
  id: string,
  payload: {
    type?: 'project' | 'collab'
    projectId?: string | null
    message?: string
    status?: string
    approved?: boolean
  },
) {
  return request<{ invite: unknown }>(`/api/admin/invites/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  })
}

export function adminDeleteInvite(id: string, params: { type: 'project' | 'collab'; projectId?: string | null }) {
  const q = new URLSearchParams()
  q.set('type', params.type)
  if (params.projectId) q.set('projectId', params.projectId)
  return request<{ ok: boolean }>(`/api/admin/invites/${id}?${q}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  })
}

/** Which parts of the members' app are on (the admin panel's switches, server settings). */
export type Features = { skillsProjects: boolean; christmasTheme: boolean; smsLogin?: boolean }

export function fetchFeatures() {
  return request<{ seatCount: number; features: Features }>('/api/config').then((r) => r.features)
}

// —— The members' panel (/#/panel, product owner 2026-11-27): its own sign-in, apart from the staff panel's. ——

/** The panel's session, kept for this browser tab only: closing the tab signs the panel out. */
const PANEL_TOKEN_KEY = 'planb_panel_token'

export function getPanelToken() {
  try {
    return sessionStorage.getItem(PANEL_TOKEN_KEY)
  } catch {
    return null
  }
}

export function setPanelToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(PANEL_TOKEN_KEY, token)
    else sessionStorage.removeItem(PANEL_TOKEN_KEY)
  } catch {
    // Storage blocked: the session lasts as long as this page does.
  }
}

/** One member as the panel's table shows them (server/dataPanel.js chooses these fields, and nothing secret). */
export type PanelMember = {
  id: string
  name: string
  contact: string
  verified: boolean
  createdAt: string | null
  lastLoginAt: string | null
  lastSeenAt: string | null
  skills: string[]
  xp: number
  invited: number
  clubUntil: string | null
  orders: number
  spent: number
  sms: boolean
  seeded: boolean
}

export type PanelSummary = { total: number; joinedThisWeek: number; activeThisWeek: number; verified: number; club: number; spent: number }

export function panelLogin(username: string, password: string) {
  return request<{ token: string }>('/api/panel/login', { method: 'POST', body: JSON.stringify({ username, password }) })
}

export function panelLogout() {
  const token = getPanelToken()
  setPanelToken(null)
  if (!token) return Promise.resolve({ ok: true })
  return request<{ ok: boolean }>('/api/panel/logout', { method: 'POST', headers: { 'x-panel-token': token } })
}

export function fetchPanelMembers() {
  return request<{ members: PanelMember[]; summary: PanelSummary }>('/api/panel/members', {
    headers: { 'x-panel-token': getPanelToken() || '' },
  })
}
