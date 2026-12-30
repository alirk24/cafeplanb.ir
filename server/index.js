import express from 'express'
import { mountRecommendations, recordPairing, featuredItems } from './recommendations.js'
import cors from 'cors'
import { createHash, randomBytes, randomUUID, randomInt } from 'crypto'
import fs from 'fs'
import net from 'net'
import path from 'path'
import { fileURLToPath } from 'url'
import { closeDb, flushDb, initDb, loadDb, saveDb } from './db.js'
import { combinedStatus, departmentOf, departmentOrder, departmentOrders, inDepartment, orderDepartments, staffDepartment } from './departments.js'
import {
  attachRealtime,
  disconnectUser,
  isOnline,
  notifyConversation,
  notifyStaff,
  sendToUser,
  setAlwaysOnline,
} from './realtime.js'
import { recordRound as recordSumoRound } from './sumo.js'
import { createSumoLive } from './sumoLive.js'
import { createBattleLive } from './battleLive.js'
import { createSiegeLive } from './siegeLive.js'
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_INFO,
  mailEnabled,
  sendCodeEmail,
  sendTestEmail,
  setUpMail,
  templateFor,
  useTemplates,
} from './mail.js'
import { REPORT_REASONS, blockBetween, blockedByMe, hiddenFrom } from './safety.js'
import {
  MIN_PASSWORD,
  ROLES,
  permissionsFor,
  adminGuard,
  can,
  closeSession,
  closeSessionById,
  hashStaffPassword,
  keepOnlySession,
  logStaffAction,
  loginBlocked,
  migrateStaff,
  noteFailedLogin,
  openSession,
  publicStaffMember,
  sessionsView,
  staffByToken,
  staffPasswordMatch,
} from './staff.js'
import { accessSettings, configurable, requires, validAccess, writableOrder } from './staffAccess.js'
import { latinKeys, persianSpellings } from './latinKeys.js'
import {
  MAX_PER_ITEM,
  UNITS,
  followOrderStatus,
  availableStock,
  menuAvailability,
  reservedStock,
  stockProblem,
  ingredientInput,
  dailyAccounting,
  itemProfits,
  monthlyProfit,
  moveStock,
  receiveStock,
  MOST_COST,
  recipeOf,
  seedInventory,
  servingsLeft,
} from './inventory.js'
import { DEFAULT_SMS_TEXTS, notifyMember, smsTextFor, useSmsTexts } from './notify.js'
import { mobileOf, sendCodeSms, setUpSms, smsAuthEnabled, smsEnabled } from './sms.js'
import {
  IMAGE_MAX_BYTES,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_SECONDS,
  VOICE_MAX_BYTES,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  VOICE_MAX_SECONDS,
  VOICE_MIN_SECONDS,
  dropUnnamedMedia,
  kindOf,
  mayStore,
  mediaPath,
  sniffMedia,
  sniffVoice,
  storeMedia,
  sweepMedia,
} from './media.js'
import { backfillMissingPaymentTypes, filterOrders, iranDayKey, PAYMENT_TYPES, publicOrder, staffOrder } from './orderViews.js'
import { MENU_PHOTO_MAX_BYTES, itemWithPhoto, menuPhotoId, seedMenuPhotos } from './menuPhotos.js'
import { NEW_GAME_KINDS, applyMove, awaitsMove, kindOf as gameKind, newGame } from './games.js'
import { STEP as SOCCER_STEP } from '../shared/soccer.js'
import { STEP as POOL_STEP } from '../shared/pool.js'
import { memberRows, panelLogin, panelLogout, panelSession } from './dataPanel.js'
import { BOT_ID, BOT_LEVELS, BOT_NAME, botLevel, connect4Move, dotsMove, dozMove, poolMove, rpsMove, soccerMove, tanksMove, backgammonMove, chessMove, checkersMove } from './bot.js'
import { keepSoloBest, soloBestOf } from './soloGames.js'
import {
  ACTIVITIES,
  activityPoints,
  creditGameWin,
  creditMission,
  ensureInviteCodes,
  ensureXp,
  giveInviteCode,
  inviterByCode,
  leaderboard,
  normalizeInviteCode,
  readActivityPoints,
  recordInvite,
} from './xp.js'
import {
  addSubmission,
  missionsForMember,
  newMission,
  readMissionInput,
  reviewSubmission,
  submitProblem,
} from './missions.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, '..', 'data')
const PORT = process.env.PORT || 8787
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'planb2026'
/** Staff roles and what each may do live in staff.js (ROLES); this name stays for the payroll's labels. */
const STAFF_ROLES = new Proxy({}, { get: (_, role) => (ROLES[role] ? { id: role, label: ROLES[role].label } : undefined) })

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })

/**
 * The café's menu, as printed on the table card (prices are the card's thousands of tomans). The database reads
 * the menu back ordered by id, so the ids are numbered in the card's order: hot coffee, cold coffee, shakes,
 * tea, cakes. Robusta and arabica versions of a coffee are separate items named with their bean, because an
 * order keeps only an item's name.
 */
const defaultMenu = [
  { id: 'm01', category: 'قهوه گرم', name: 'اسپرسو سینگل (روبوستا)', price: 180000, desc: '' },
  { id: 'm02', category: 'قهوه گرم', name: 'اسپرسو سینگل (عربیکا)', price: 250000, desc: '' },
  { id: 'm03', category: 'قهوه گرم', name: 'اسپرسو دبل (روبوستا)', price: 190000, desc: '' },
  { id: 'm04', category: 'قهوه گرم', name: 'اسپرسو دبل (عربیکا)', price: 260000, desc: '' },
  { id: 'm05', category: 'قهوه گرم', name: 'امریکانو (روبوستا)', price: 195000, desc: '' },
  { id: 'm06', category: 'قهوه گرم', name: 'امریکانو (عربیکا)', price: 265000, desc: '' },
  { id: 'm07', category: 'قهوه گرم', name: 'لته', price: 270000, desc: '' },
  { id: 'm08', category: 'قهوه گرم', name: 'لته نوتلا', price: 310000, desc: '' },
  { id: 'm09', category: 'قهوه گرم', name: 'پامپکین اسپایس لته', price: 310000, desc: '' },
  { id: 'm10', category: 'قهوه گرم', name: 'موکا', price: 310000, desc: '' },
  { id: 'm11', category: 'قهوه گرم', name: 'کاپوچینو', price: 265000, desc: '' },
  { id: 'm12', category: 'قهوه گرم', name: 'کورتادو', price: 250000, desc: '' },
  { id: 'm13', category: 'قهوه گرم', name: 'کارامل ماکیاتو', price: 300000, desc: '' },
  { id: 'm14', category: 'قهوه گرم', name: 'V60', price: 350000, desc: '' },
  { id: 'm15', category: 'قهوه سرد', name: 'آیس لته', price: 290000, desc: '' },
  { id: 'm16', category: 'قهوه سرد', name: 'آیس موکا', price: 330000, desc: '' },
  { id: 'm17', category: 'قهوه سرد', name: 'آیس کارامل ماکیاتو', price: 320000, desc: '' },
  { id: 'm18', category: 'قهوه سرد', name: 'کلد برو', price: 310000, desc: '' },
  { id: 'm19', category: 'شیک و نوشیدنی', name: 'شیک موز شکلات', price: 340000, desc: '' },
  { id: 'm20', category: 'شیک و نوشیدنی', name: 'شیک لوتوس', price: 380000, desc: '' },
  { id: 'm21', category: 'شیک و نوشیدنی', name: 'شیک نوتلا', price: 365000, desc: '' },
  { id: 'm22', category: 'شیک و نوشیدنی', name: 'شیک توت‌فرنگی نوتلا', price: 378000, desc: '' },
  { id: 'm23', category: 'شیک و نوشیدنی', name: 'شیک کره بادام‌زمینی', price: 410000, desc: '' },
  { id: 'm24', category: 'شیک و نوشیدنی', name: 'هات چاکلت', price: 270000, desc: '' },
  { id: 'm25', category: 'شیک و نوشیدنی', name: 'آفوگاتو', price: 265000, desc: '' },
  { id: 'm26', category: 'شیک و نوشیدنی', name: 'آفوگاتو اسپشیال', price: 345000, desc: '' },
  { id: 'm27', category: 'چای و دمنوش', name: 'چای', price: 100000, desc: '' },
  { id: 'm28', category: 'چای و دمنوش', name: 'چای زعفران', price: 170000, desc: '' },
  { id: 'm29', category: 'چای و دمنوش', name: 'چای ماسالا', price: 273000, desc: '' },
  { id: 'm30', category: 'چای و دمنوش', name: 'چای کرک', price: 285000, desc: '' },
  { id: 'm31', category: 'چای و دمنوش', name: 'چای سبز', price: 177000, desc: '' },
  { id: 'm32', category: 'چای و دمنوش', name: 'دمنوش آرامش', price: 170000, desc: '' },
  { id: 'm33', category: 'چای و دمنوش', name: 'دمنوش انرژی', price: 170000, desc: '' },
  { id: 'm34', category: 'چای و دمنوش', name: 'دمنوش لاغری', price: 170000, desc: '' },
  { id: 'm35', category: 'چای و دمنوش', name: 'دمنوش سرماخوردگی', price: 170000, desc: '' },
  { id: 'm36', category: 'کیک و دسر', name: 'کیک تیرامیسو', price: 360000, desc: '' },
  { id: 'm37', category: 'کیک و دسر', name: 'چیزکیک سن سباستین', price: 238000, desc: '' },
  { id: 'm38', category: 'کیک و دسر', name: 'چیزکیک دبل چاکلت', price: 280000, desc: '' },
  { id: 'm39', category: 'کیک و دسر', name: 'چیزکیک نوتلا', price: 266000, desc: '' },
  { id: 'm40', category: 'کیک و دسر', name: 'کوکی شکلات گردو', price: 78000, desc: '' },
]

/** The ids of the menu the app shipped with before the printed card; a database still holding exactly
 * that menu is switched to the card's once. A menu anyone has changed by hand is left alone. */
const retiredDefaultMenuIds = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 't1', 't2', 't3', 'f1', 'f2', 'f3', 'f4', 'd1', 'd2'])



const skillCatalog = [
  {
    id: 'dev',
    name: 'برنامه‌نویسی',
    avatar: { icon: 'code', color: '#1a2744', accent: '#7dd3fc' },
    questions: [
      { id: 'exp', label: 'چند سال تجربه داری؟' },
      { id: 'stack', label: 'با چه زبان یا ابزاری کار می‌کنی؟' },
      { id: 'help', label: 'در چه موضوعی می‌تونی کمک کنی؟' },
    ],
  },
  {
    id: 'design',
    name: 'طراحی',
    avatar: { icon: 'design', color: '#e85a2a', accent: '#ffd6c8' },
    questions: [
      { id: 'field', label: 'حوزه طراحی‌ات چیست؟ (UI، گرافیک، …)' },
      { id: 'tools', label: 'با چه ابزارهایی کار می‌کنی؟' },
      { id: 'style', label: 'سبک کار یا نمونه بارزت چیست؟' },
    ],
  },
  {
    id: 'photo',
    name: 'عکاسی',
    avatar: { icon: 'photo', color: '#243456', accent: '#fbbf24' },
    questions: [
      { id: 'genre', label: 'چه سبکی عکاسی می‌کنی؟' },
      { id: 'gear', label: 'با چه دوربین یا ابزاری کار می‌کنی؟' },
      { id: 'share', label: 'چه چیزی از تجربه‌ات می‌تونی به اشتراک بذاری؟' },
    ],
  },
  {
    id: 'music',
    name: 'موسیقی',
    avatar: { icon: 'music', color: '#5b21b6', accent: '#ddd6fe' },
    questions: [
      { id: 'instrument', label: 'چه ساز یا نقشی داری؟' },
      { id: 'genre', label: 'سبک مورد علاقه‌ات چیست؟' },
      { id: 'collab', label: 'چطور می‌تونی با دیگران همکاری کنی؟' },
    ],
  },
  {
    id: 'write',
    name: 'نویسندگی',
    avatar: { icon: 'write', color: '#0f766e', accent: '#99f6e4' },
    questions: [
      { id: 'form', label: 'چه چیزی می‌نویسی؟ (مقاله، داستان، کپی، …)' },
      { id: 'topic', label: 'موضوع‌های اصلی‌ات چیست؟' },
      { id: 'help', label: 'در چه بخشی می‌تونی راهنمایی کنی؟' },
    ],
  },
  {
    id: 'marketing',
    name: 'بازاریابی',
    avatar: { icon: 'marketing', color: '#b45309', accent: '#fde68a' },
    questions: [
      { id: 'channel', label: 'در چه کانالی تخصص داری؟' },
      { id: 'exp', label: 'چه تجربه‌ای در رشد کسب‌وکار داری؟' },
      { id: 'tip', label: 'یک نکته کاربردی از کارت بگو' },
    ],
  },
  {
    id: 'teach',
    name: 'آموزش',
    avatar: { icon: 'teach', color: '#1d4ed8', accent: '#bfdbfe' },
    questions: [
      { id: 'subject', label: 'چه چیزی درس می‌دهی؟' },
      { id: 'level', label: 'برای چه سطحی مناسب‌تری؟' },
      { id: 'method', label: 'روش آموزش‌ات چگونه است؟' },
    ],
  },
  {
    id: 'cook',
    name: 'آشپزی',
    avatar: { icon: 'cook', color: '#b91c1c', accent: '#fecaca' },
    questions: [
      { id: 'cuisine', label: 'چه نوع آشپزی بلدی؟' },
      { id: 'signature', label: 'غذای امضای تو چیست؟' },
      { id: 'share', label: 'چه نکته‌ای به بقیه پیشنهاد می‌کنی؟' },
    ],
  },
  {
    id: 'lang',
    name: 'زبان‌های خارجی',
    avatar: { icon: 'lang', color: '#0369a1', accent: '#bae6fd' },
    questions: [
      { id: 'langs', label: 'چه زبان‌هایی بلدی؟' },
      { id: 'level', label: 'سطح‌ات تقریباً چقدر است؟' },
      { id: 'help', label: 'در چه زمینه‌ای می‌تونی کمک کنی؟' },
    ],
  },
  {
    id: 'biz',
    name: 'کسب‌وکار',
    avatar: { icon: 'biz', color: '#334155', accent: '#e2e8f0' },
    questions: [
      { id: 'field', label: 'حوزه کسب‌وکارت چیست؟' },
      { id: 'exp', label: 'چه تجربه‌ای داری؟' },
      { id: 'offer', label: 'چه کمکی می‌تونی به جامعه کافه بکنی؟' },
    ],
  },
]

function buildAvatar(skillDef, name) {
  const base = skillDef.avatar || { icon: 'code', color: '#1a2744', accent: '#f4f0e6' }
  const seed = [...String(name || '')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  return {
    icon: base.icon,
    color: base.color,
    accent: base.accent,
    seed: seed % 360,
    initial: String(name || '?').trim().charAt(0) || '?',
  }
}

function buildDefaultStaff() {
  const now = new Date().toISOString()
  return [
    {
      id: 'staff-manager',
      username: 'manager',
      name: 'مدیر کافه',
      role: 'manager',
      passwordHash: hashPassword(ADMIN_PASSWORD),
      salary: 25000000,
      token: null,
      createdAt: now,
    },
    {
      id: 'staff-barista',
      username: 'barista',
      name: 'باریستا',
      role: 'barista',
      passwordHash: hashPassword('barista2026'),
      salary: 18000000,
      token: null,
      createdAt: now,
    },
  ]
}

function publicStaff(staff) {
  const role = STAFF_ROLES[staff.role] || STAFF_ROLES.barista
  return {
    id: staff.id,
    username: staff.username,
    name: staff.name,
    role: staff.role,
    roleLabel: role.label,
    permissions: role.permissions,
    salary: staff.salary || 0,
  }
}

/** A contact as it is compared: Persian keys as their Latin ones (latinKeys.js), so «۰۹۱۲…» is 0912…. */
function normalizeContact(value) {
  const text = latinKeys(String(value || '').trim()).toLowerCase()
  return mobileOf(text) || text
}

/**
 * A contact or password from a form, in Latin keys: the fields already send them so, an older page may not.
 * Contacts are trimmed; a password is kept exactly as typed.
 */
function latinContact(value) {
  return typeof value === 'string' ? latinKeys(value.trim()).slice(0, 80) : ''
}

function latinPassword(value) {
  return typeof value === 'string' ? latinKeys(value) : ''
}

function isValidContact(contact) {
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)
  const digits = contact.replace(/[\s\-()]/g, '')
  const isPhone = /^0?9\d{9}$/.test(digits) || /^\+?\d{10,15}$/.test(digits)
  return isEmail || isPhone
}

function hashPassword(password) {
  return createHash('sha256').update(`planb:${password}`).digest('hex')
}

function makeToken() {
  return randomBytes(24).toString('hex')
}

function makeTempPassword() {
  return randomBytes(4).toString('hex')
}

function parseMeetAt(body) {
  const meetAtRaw = typeof body?.meetAt === 'string' ? body.meetAt.trim() : ''
  if (!meetAtRaw) {
    return { error: 'روز ملاقات را مشخص کن' }
  }
  const meetAtDate = new Date(meetAtRaw)
  if (Number.isNaN(meetAtDate.getTime())) {
    return { error: 'روز ملاقات معتبر نیست' }
  }
  const startToday = new Date()
  startToday.setHours(0, 0, 0, 0)
  const dayStart = new Date(meetAtDate)
  dayStart.setHours(0, 0, 0, 0)
  if (dayStart.getTime() < startToday.getTime()) {
    return { error: 'روز ملاقات باید امروز یا بعد باشد' }
  }
  const maxMs = 6 * 24 * 60 * 60 * 1000
  if (dayStart.getTime() > startToday.getTime() + maxMs) {
    return { error: 'روز ملاقات فقط تا ۷ روز آینده قابل انتخاب است' }
  }
  // فقط روز؛ ظهر محلی نرمال‌سازی می‌شود
  dayStart.setHours(12, 0, 0, 0)
  return { meetAt: dayStart.toISOString() }
}

function createReservation(db, payload) {
  if (!Array.isArray(db.reservations)) db.reservations = []
  const reservation = {
    id: randomUUID(),
    ...payload,
    status: payload.status || 'held',
    createdAt: new Date().toISOString(),
  }
  db.reservations.unshift(reservation)
  return reservation
}

function conversationKey(userA, userB) {
  return [userA, userB].sort().join(':')
}

function ensureConversation(db, userA, userB) {
  if (!Array.isArray(db.conversations)) db.conversations = []
  const key = conversationKey(userA, userB)
  let conv = db.conversations.find((c) => c.key === key)
  if (!conv) {
    conv = {
      id: randomUUID(),
      key,
      userIds: [userA, userB].sort(),
      messages: [],
      readAt: {},
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    }
    db.conversations.unshift(conv)
  }
  if (!conv.readAt) conv.readAt = {}
  if (!Array.isArray(conv.messages)) conv.messages = []
  return conv
}

/**
 * Reading is a watermark, as in Belavo: once `userId` has seen a message, everything the other person sent up to
 * it is read. `conv.readAt[userId]` holds that point, and each message it passes gets its own `readAt` (when it
 * was read), which the sender's "message info" shows. Returns whether anything changed.
 */
function markReadThrough(conv, userId, throughIso) {
  conv.readAt = conv.readAt || {}
  const through = new Date(throughIso).getTime()
  const before = conv.readAt[userId] ? new Date(conv.readAt[userId]).getTime() : 0
  if (!Number.isFinite(through) || through <= before) return false
  conv.readAt[userId] = new Date(through).toISOString()
  const now = new Date().toISOString()
  for (const m of conv.messages || []) {
    if (m.fromUserId !== userId && !m.readAt && new Date(m.createdAt).getTime() <= through) m.readAt = now
  }
  return true
}

function pushChatMessage(db, fromUserId, toUserId, payload) {
  const conv = ensureConversation(db, fromUserId, toUserId)
  const message = {
    id: randomUUID(),
    fromUserId,
    createdAt: new Date().toISOString(),
    ...payload,
  }
  conv.messages.push(message)
  conv.updatedAt = message.createdAt
  // move conversation to top
  db.conversations = [
    conv,
    ...(db.conversations || []).filter((c) => c.id !== conv.id),
  ]
  notifyConversation(conv, message)
  return { conv, message }
}

const DOZ_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
]

function dozWinner(board) {
  for (const [a, b, c] of DOZ_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a]
  }
  if ((board || []).every(Boolean)) return 'draw'
  return null
}

// A chat can hold several kinds of game, each with its own latest one. Doz games carry no `kind` (they came
// first); the others do (gameKind, games.js's kindOf).
const isLadders = (game) => game?.kind === 'ladders'
const GAME_KINDS = ['doz', 'ladders', ...NEW_GAME_KINDS]
/** The latest game of each kind in these messages (the messages that hold them). */
const latestGames = (messages) =>
  GAME_KINDS.map((kind) => messages.findLast((m) => m.type === 'game' && m.game && gameKind(m.game) === kind)).filter(Boolean)
/** What a chat's last message says in the chats list, for a game. */
const GAME_NAMES = { doz: 'دوز', ladders: 'مارپله', connect4: 'چهار در یک ردیف', rps: 'سنگ، کاغذ، قیچی', dots: 'نقطه‌ها و خانه‌ها', sumo: 'سومو', soccer: 'فوتبال', pool: 'بیلیارد', battle: 'نبرد برج‌ها', tanks: 'تانک‌ها', backgammon: 'تخته نرد', chess: 'شطرنج', checkers: 'چکرز', siege: 'تیرکمون' }

// Snakes and ladders, on the usual 10 x 10 board. A square at the foot of a ladder or the head of a snake sends
// the piece to the square it maps to.
const LADDERS_LAST_SQUARE = 100
const LADDERS_DIE_SIDES = 6
const LADDERS_JUMPS = {
  // ladders
  4: 14, 9: 31, 20: 38, 28: 84, 40: 59, 51: 67, 63: 81, 71: 91,
  // snakes
  17: 7, 54: 34, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 99: 78,
}

function findDozMessage(conv, gameId) {
  return (conv.messages || []).find((m) => m.type === 'game' && m.game?.id === gameId) || null
}

function touchConversation(db, conv) {
  conv.updatedAt = new Date().toISOString()
  db.conversations = [conv, ...(db.conversations || []).filter((c) => c.id !== conv.id)]
}

function updateCardStatus(db, kind, refId, status) {
  for (const conv of db.conversations || []) {
    for (const msg of conv.messages || []) {
      if (msg.type === 'card' && msg.card?.kind === kind && msg.card?.refId === refId) {
        msg.card.status = status
        msg.card.updatedAt = new Date().toISOString()
        notifyConversation(conv, msg)
      }
    }
  }
}

function syncSocialFromLegacy(db) {
  let dirty = false
  for (const proposal of db.proposals || []) {
    if (!proposal.fromUserId || !proposal.toUserId) continue
    const conv = ensureConversation(db, proposal.fromUserId, proposal.toUserId)
    const exists = (conv.messages || []).some(
      (m) => m.type === 'card' && m.card?.kind === 'collab_proposal' && m.card?.refId === proposal.id,
    )
    if (!exists && !(conv.removedCardRefs || []).includes(proposal.id)) {
      conv.messages.push({
        id: randomUUID(),
        fromUserId: proposal.fromUserId,
        type: 'card',
        card: {
          kind: 'collab_proposal',
          refId: proposal.id,
          title: `پیشنهاد همکاری${proposal.toSkillName ? ` · ${proposal.toSkillName}` : ''}`,
          message: proposal.message,
          status: proposal.status,
        },
        createdAt: proposal.createdAt || new Date().toISOString(),
      })
      conv.updatedAt = proposal.createdAt || conv.updatedAt
      dirty = true
    }
  }
  for (const project of db.projects || []) {
    for (const invite of project.invites || []) {
      if (!invite.toUserId || !project.ownerId) continue
      const conv = ensureConversation(db, project.ownerId, invite.toUserId)
      const exists = (conv.messages || []).some(
        (m) => m.type === 'card' && m.card?.kind === 'project_invite' && m.card?.refId === invite.id,
      )
      if (!exists && !(conv.removedCardRefs || []).includes(invite.id)) {
        conv.messages.push({
          id: randomUUID(),
          fromUserId: project.ownerId,
          type: 'card',
          card: {
            kind: 'project_invite',
            refId: invite.id,
            projectId: project.id,
            title: `دعوت به پروژه «${project.title}»`,
            message: invite.message,
            meetAt: invite.meetAt || null,
            status: invite.status,
          },
          createdAt: invite.createdAt || new Date().toISOString(),
        })
        conv.updatedAt = invite.createdAt || conv.updatedAt
        dirty = true
      }
    }
    for (const req of project.joinRequests || []) {
      if (!req.fromUserId || !project.ownerId) continue
      const conv = ensureConversation(db, req.fromUserId, project.ownerId)
      const exists = (conv.messages || []).some(
        (m) => m.type === 'card' && m.card?.kind === 'join_request' && m.card?.refId === req.id,
      )
      if (!exists && !(conv.removedCardRefs || []).includes(req.id)) {
        conv.messages.push({
          id: randomUUID(),
          fromUserId: req.fromUserId,
          type: 'card',
          card: {
            kind: 'join_request',
            refId: req.id,
            projectId: project.id,
            title: `درخواست همکاری در «${project.title}»`,
            message: req.message,
            status: req.status,
          },
          createdAt: req.createdAt || new Date().toISOString(),
        })
        conv.updatedAt = req.createdAt || conv.updatedAt
        dirty = true
      }
    }
  }
  return dirty
}

function peerPreview(db, userId) {
  const user = (db.users || []).find((u) => u.id === userId)
  const profile = findUserProfile(db, userId)
  return {
    id: userId,
    name: user?.name || profile?.name || 'کاربر',
    avatar: avatarFor(db, userId),
    skillName: profile?.skillName || user?.skillName || null,
    online: isOnline(userId),
    lastSeenAt: user?.lastSeenAt || null,
    // The computer to play against: its chat is only the game board.
    ...(user?.bot ? { bot: true } : {}),
  }
}

function updateReservationStatus(db, reservationId, status) {
  const reservation = (db.reservations || []).find((r) => r.id === reservationId)
  if (!reservation) return null
  reservation.status = status
  reservation.updatedAt = new Date().toISOString()
  return reservation
}

function randomPastIso(fromIso = null, withinDays = 45) {
  const now = Date.now()
  const from = fromIso ? new Date(fromIso).getTime() : now - withinDays * 24 * 60 * 60 * 1000
  const start = Number.isFinite(from) ? Math.min(from, now) : now - withinDays * 24 * 60 * 60 * 1000
  const t = start + Math.floor(Math.random() * Math.max(1, now - start))
  return new Date(t).toISOString()
}

function ensureDbShape(db) {
  let dirty = false
  // Limited accounts and the skill discount are gone (2026-11-19): the fields that carried them are dropped
  // from what is stored, so nothing reads a stale "limited" later.
  for (const record of [...(db.users || []), ...(db.profiles || [])]) {
    for (const field of ['accessLevel', 'discountPercent']) {
      if (field in record) {
        delete record[field]
        dirty = true
      }
    }
  }
  for (const key of [
    'profiles',
    'users',
    'proposals',
    'projects',
    'reservations',
    'conversations',
    'orders',
    'menu',
  ]) {
    if (!Array.isArray(db[key])) {
      db[key] = []
      dirty = true
    }
  }
  if (!Array.isArray(db.staff) || db.staff.length === 0) {
    db.staff = buildDefaultStaff()
    dirty = true
  }
  if (
    !db.menu.length ||
    (db.menu.length === retiredDefaultMenuIds.size && db.menu.every((m) => retiredDefaultMenuIds.has(m.id)))
  ) {
    db.menu = structuredClone(defaultMenu)
    dirty = true
  }
  applyMenuOrder(db)
  if (!Number.isFinite(Number(db.seatCount))) {
    db.seatCount = 20
    dirty = true
  }
  for (const p of db.projects) {
    if (p.approved === undefined) {
      p.approved = true
      dirty = true
    }
    if (!Array.isArray(p.joinRequests)) {
      p.joinRequests = []
      dirty = true
    }
    if (!Array.isArray(p.invites)) {
      p.invites = []
      dirty = true
    }
    if (!Array.isArray(p.members)) {
      p.members = []
      dirty = true
    }
    for (const inv of p.invites || []) {
      if (inv.approved === undefined) {
        inv.approved = true
        dirty = true
      }
    }
  }
  for (const p of db.profiles || []) {
    if (p.approved === undefined) {
      p.approved = true
      dirty = true
    }
    if (!p.userId && (p.answers || p.contact)) {
      const contact =
        (typeof p.contact === 'string' && p.contact.trim()) ||
        `seed-${randomUUID().slice(0, 8)}@planb.local`
      const createdAt = p.createdAt || randomPastIso(null, 60)
      const user = {
        id: randomUUID(),
        name: p.name || 'کاربر',
        contact,
        passwordHash: hashPassword('planb2026'),
        token: makeToken(),
        skillId: p.skillId || null,
        skillName: p.skillName || null,
        avatar: p.avatar || null,
        autoCreated: true,
        createdAt,
        lastLoginAt: randomPastIso(createdAt, 45),
      }
      db.users.push(user)
      p.userId = user.id
      p.contact = contact
      if (p.profileComplete == null && Object.keys(p.answers || {}).length > 0) {
        p.profileComplete = true
      }
      dirty = true
    }
  }
  for (const u of db.users || []) {
    if (!u.createdAt) {
      u.createdAt = randomPastIso(null, 60)
      dirty = true
    }
    if (!u.lastLoginAt) {
      u.lastLoginAt = randomPastIso(u.createdAt, 45)
      dirty = true
    }
  }
  for (const p of db.proposals || []) {
    if (p.approved === undefined) {
      p.approved = true
      dirty = true
    }
  }
  return dirty
}

function findUserProfiles(db, userId) {
  return (db.profiles || []).filter((p) => p.userId === userId)
}

/**
 * A member's picture everywhere in the app (product owner, 2026-11-21): the photo they chose; without one, the
 * icon of their first skill (the oldest they added); without a skill, null, which the app draws as a plain person.
 * A photo comes with the first skill's colours too, for the moment before it loads.
 */
/** The computer's picture: a robot on the accent orange. */
const BOT_AVATAR = { icon: 'robot', color: '#e85a2a', accent: '#fffaf0', seed: 0, initial: '' }

function avatarFor(db, userOrId) {
  const user = typeof userOrId === 'string' ? userById(db, userOrId) : userOrId
  if (!user) return null
  if (user.bot) return BOT_AVATAR
  const first = findUserProfiles(db, user.id)
    .filter((p) => p.avatar)
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))[0]
  const skillAvatar = first?.avatar || null
  if (user.photo?.id) return { ...(skillAvatar || { icon: 'person', color: '#1a2744', accent: '#f4f0e6', seed: 0, initial: '' }), photo: user.photo.id }
  return skillAvatar
}

function findUserProfile(db, userId) {
  const all = findUserProfiles(db, userId)
  return all.find((p) => p.profileComplete) || all[0] || null
}

function userById(db, id) {
  return (db.users || []).find((u) => u.id === id) || null
}

function publicUser(user, profile = null, db = null) {
  const profiles = db ? findUserProfiles(db, user.id) : profile ? [profile] : []
  const primary = profile || profiles[0] || null
  return {
    id: user.id,
    name: user.name,
    contact: user.contact || '',
    avatar: db ? avatarFor(db, user) : user.avatar || primary?.avatar || null,
    hasPhoto: Boolean(user.photo?.id),
    profileComplete: Boolean(user.contact) && Boolean(user.passwordHash),
    skillId: primary?.skillId || user.skillId || null,
    skillName: primary?.skillName || user.skillName || null,
    skills: profiles.map((p) => ({
      id: p.id,
      skillId: p.skillId,
      skillName: p.skillName,
      profileComplete: p.profileComplete !== false,
    })),
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt || user.createdAt || null,
    // The member's own invite code, points and how many signed up with the code (xp.js); only ever sent to them.
    inviteCode: user.inviteCode || null,
    xp: typeof user.xp === 'number' ? user.xp : 0,
    inviteCount: user.inviteCount || 0,
    // How hard the computer plays against them (bot.js), as they chose on the games page.
    botLevel: botLevel(user.botLevel),
    // Their best in each one-player game (0: not played yet); balance's alone too, for a page from before the rest.
    soloBest: soloBestOf(user),
    balanceBest: soloBestOf(user).balance,
    // Social Club text messages (notify.js): on unless the member turned them off.
    smsNotifications: user.smsNotifications !== false,
  }
}

function findUserByToken(db, token) {
  if (!token) return null
  return (db.users || []).find((u) => u.token === token) || null
}

/** The admin guard (staff.js) in front of /api/admin has found the staff member and checked their role. */
function requireAdmin(req, res, next) {
  if (!req.staff) return res.status(401).json({ error: 'دوباره وارد پنل شوید', code: 'ADMIN_AUTH' })
  next()
}

// ---------- Staff settings: feature flags and the address allow-list ----------

/** Defaults for settings that the owner has not changed yet. */
const FLAG_DEFAULTS = {
  clubSubscription: false,
  christmasTheme: true,
  // Skills (skill profiles and proposals) and projects in the members' app (product owner, 2026-11-23: off
  // for now). Off, the app hides them and the server refuses to make or change any; what exists is kept.
  skillsProjects: false,
}
/** These accounts always count as subscribed (product owner, 2026-11-19). Compared without regard to case. */
const ALWAYS_SUBSCRIBED_CONTACTS = ['hamed75kazemii@gmail.com']
const CLUB_SUBSCRIPTION_DAYS = 30
const MAX_ALLOWED_ADDRESSES = 50
const CLUB_REQUIRED_MESSAGE =
  'برای ورود به پروفایلت یا اشتراک یک‌ماههٔ «پلن بی کلاب» تهیه کن، یا با اینترنت کافه پلن بی وارد پروفایلت شو.'

function settingsOf(db) {
  const stored = db.settings || {}
  return {
    flags: { ...FLAG_DEFAULTS, ...(stored.flags || {}) },
    // Addresses (or IPv4 ranges like 192.168.1.0/24) that count as "inside the cafe".
    ipWhitelist: Array.isArray(stored.ipWhitelist) ? stored.ipWhitelist : [],
  }
}

/**
 * The visitor's address. Behind nginx or the dev proxy the request comes from this machine and the real
 * address is in X-Forwarded-For; that header is believed only from loopback, so nobody can claim to be inside
 * the cafe by sending it themselves.
 */
function requestIp(req) {
  const direct = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '')
  const forwarded = req.headers['x-forwarded-for']
  const loopback = direct === '::1' || direct.startsWith('127.')
  if (loopback && typeof forwarded === 'string' && forwarded) {
    return forwarded.split(',')[0].trim().replace(/^::ffff:/, '')
  }
  return direct
}

const ipv4ToNumber = (ip) => {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
}

/** Whether an address is on the list: an exact match, or inside an IPv4 range written as a.b.c.d/n. */
function addressAllowed(ip, list) {
  return list.some((entry) => {
    if (!entry.includes('/')) return entry === ip
    const [base, bitsText] = entry.split('/')
    const bits = Number(bitsText)
    const baseNumber = ipv4ToNumber(base)
    const ipNumber = ipv4ToNumber(ip)
    if (baseNumber === null || ipNumber === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
    return (baseNumber & mask) === (ipNumber & mask)
  })
}

const alwaysSubscribed = (user) =>
  ALWAYS_SUBSCRIBED_CONTACTS.includes(String(user?.contact || '').trim().toLowerCase())

const subscriptionActive = (user) =>
  alwaysSubscribed(user) || (user?.clubUntil ? new Date(user.clubUntil).getTime() > Date.now() : false)

/**
 * planB club: with the flag on, a member's own profile opens only for a subscriber or from the cafe's network.
 * With the flag off (the default) this lets everyone through, as before.
 */
function requireClubAccess(req, res, next) {
  const settings = settingsOf(loadDb())
  if (!settings.flags.clubSubscription) return next()
  if (subscriptionActive(req.user) || addressAllowed(requestIp(req), settings.ipWhitelist)) return next()
  res.status(403).json({ error: CLUB_REQUIRED_MESSAGE, code: 'CLUB_REQUIRED' })
}

/**
 * Skills and projects while their flag is off: making or changing a skill profile, a proposal or a project is
 * refused. Reading stays open, because the app lists people from their skill profiles elsewhere (a new chat)
 * and reads the member's own details from /api/me/profiles.
 */
function skillsProjectsGate(req, res, next) {
  if (settingsOf(loadDb()).flags.skillsProjects) return next()
  const writing = req.method !== 'GET'
  const isProfiles = req.baseUrl === '/api/me/profiles'
  if (isProfiles && !writing) return next()
  res.status(403).json({ error: 'بخش مهارت‌ها و پروژه‌ها فعلاً غیرفعال است', code: 'FEATURE_OFF' })
}

function requireUser(req, res, next) {
  const db = loadDb()
  const user = findUserByToken(db, req.headers['x-user-token'])
  if (!user) {
    return res.status(401).json({ error: 'برای دیدن مهارت‌ها وارد شوید' })
  }
  req.user = user
  req.db = db
  next()
}

function startOfDay(d = new Date()) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

const app = express()
app.use(cors())
app.use(express.json())
// Skills and projects, while switched off (skillsProjectsGate).
app.use(['/api/me/profiles', '/api/proposals', '/api/projects'], skillsProjectsGate)

// Every /api/admin route: the staff member's own session, and a role that allows it (staff.js).
app.use('/api/admin', adminGuard({ loadDb, saveDb }))

// A block keeps two members apart (safety.js): nothing new may pass between them in a chat (a message, a photo, a
// voice, a reaction, a game, "read"). Reading the chat and deleting it stay allowed; reading shows nothing.
app.use('/api/social/threads/:peerId', (req, res, next) => {
  if (req.method === 'GET' || (req.method === 'DELETE' && req.path === '/')) return next()
  const db = loadDb()
  const me = findUserByToken(db, req.headers['x-user-token'])
  if (!me) return next()
  const block = blockBetween(db, me.id, req.params.peerId)
  if (!block) return next()
  res.status(403).json({
    error: block === 'me' ? 'این کاربر را مسدود کرده‌ای' : 'این گفتگو در دسترس نیست',
    code: 'BLOCKED',
  })
})

/**
 * Waits until the change this request made is in the database. Used where the answer must mean "stored"
 * (orders, sign-up, passwords, staff and menu changes); other routes let the save run in the background.
 * When the save fails it answers 503 and returns false. The change is still in memory and is retried in the
 * background, so the message asks the person to look again before repeating it (an order sent twice is worse).
 */
async function stored(res, db) {
  try {
    await saveDb(db)
    return true
  } catch {
    res.status(503).json({ error: 'سرور الان نتوانست تغییر را ذخیره کند. چند لحظه بعد دوباره نگاه کنید و اگر ثبت نشده بود، دوباره بفرستید.' })
    return false
  }
}

/**
 * The version of the web app this server ships (written by the web build into web/dist/version.json). Every API
 * answer carries it, so a page opened before a release sees that it is older and offers the person a reload
 * (web/src/appVersion.ts). Without a build (development) there is nothing to compare and nothing is sent.
 */
const APP_RELEASE = (() => {
  try {
    const file = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web', 'dist', 'version.json'), 'utf8'))
    return typeof file.build === 'string' ? { version: String(file.version || ''), build: file.build } : null
  } catch {
    return null
  }
})()

app.use('/api', (_req, res, next) => {
  if (APP_RELEASE) {
    res.set('X-App-Version', APP_RELEASE.version)
    res.set('X-App-Build', APP_RELEASE.build)
  }
  next()
})

app.get('/api/version', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(APP_RELEASE || { version: null, build: null })
})

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, brand: 'Plan B', version: APP_RELEASE?.version ?? null, build: APP_RELEASE?.build ?? null }),
)

// The menu, with how many of each item can still be ordered (`left`, null when the item takes nothing from the
// store; capped at the per-order limit, so the store's real counts stay with the staff).
function serveMenu(req, res) {
  const db = loadDb()
  const left = menuAvailability(db)
  const menu = db.menu.filter((item) => inDepartment(item, req.department)).map((m) => ({
    ...m,
    photo: menuPhotoId(m),
    left: left[m.id] === null || left[m.id] === undefined ? null : Math.min(MAX_PER_ITEM, left[m.id]),
  }))
  const popularIds = req.path === '/api/menu' ? featuredItems(db, menu) : []
  res.json({ menu, popularIds, seatCount: db.seatCount, maxPerItem: MAX_PER_ITEM })
}

app.get('/api/menu', serveMenu)
app.get('/api/admin/menu', requireAdmin, serveMenu)

// A menu item's photo, for anyone (the menu is public). The address is the photo's own random id, which changes
// with every new photo, so it can be kept for good.
app.get('/api/menu/photos/:id', (req, res) => {
  const item = itemWithPhoto(loadDb(), req.params.id)
  const file = item ? mediaPath(item.photo) : null
  if (!file) return res.status(404).json({ error: 'عکس پیدا نشد' })
  res.set('Cache-Control', 'public, max-age=31536000, immutable')
  res.set('X-Content-Type-Options', 'nosniff')
  res.type(item.photo.mime)
  res.sendFile(file)
})

app.get('/api/config', (_req, res) => {
  const db = loadDb()
  const { skillsProjects, christmasTheme } = settingsOf(db).flags
  res.set('Cache-Control', 'no-store')
  res.json({ seatCount: db.seatCount, features: { skillsProjects, christmasTheme, smsLogin: smsAuthEnabled() } })
})

app.get('/api/skills', (_req, res) => {
  res.json({ skills: skillCatalog })
})

// Registration, SMS login and recovery share single-use codes bound to their purpose.
const CODE_DIGITS = 5
const CODE_TTL_MS = 2 * 60 * 1000
const PENDING_TTL_MS = 10 * 60 * 1000
const CODE_TRIES = 5
const RESEND_AFTER_MS = 60 * 1000
const CODES_PER_CONTACT_HOUR = 5
const CODES_PER_IP_HOUR = 20
const HOUR_MS = 60 * 60 * 1000
const pendingCodes = new Map()
const codesSent = { byContact: new Map(), byIp: new Map() }

/** How a code reaches `contact` ("email" or "sms"), or null when none can, and sign-up needs no code. */
function codeChannel(contact) {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) return mailEnabled() ? 'email' : null
  return mobileOf(contact) && smsAuthEnabled() ? 'sms' : null
}

/** The contact with most of it hidden, to say where the code went. */
function maskContact(contact, channel) {
  if (channel === 'sms') {
    const m = mobileOf(contact)
    return `${m.slice(0, 4)}•••${m.slice(-3)}`
  }
  const [local, domain] = contact.split('@')
  return `${local.slice(0, 2)}•••@${domain}`
}

const hashCode = (pendingId, code) => createHash('sha256').update(`auth:${pendingId}:${code}`).digest('hex')

/** Whether another code may go to this contact and from this address now; counts it when it may. */
function mayCountCode(contactKey, ip) {
  const now = Date.now()
  const recent = (list) => (list || []).filter((t) => now - t < HOUR_MS)
  const byContact = recent(codesSent.byContact.get(contactKey))
  const byIp = recent(codesSent.byIp.get(ip))
  if (mobileOf(contactKey) && byContact.length && now - byContact.at(-1) < RESEND_AFTER_MS) return false
  if (byContact.length >= CODES_PER_CONTACT_HOUR || byIp.length >= CODES_PER_IP_HOUR) return false
  codesSent.byContact.set(contactKey, [...byContact, now])
  codesSent.byIp.set(ip, [...byIp, now])
  return true
}

/** A recovery request with no unique account gets the same public challenge, but no usable code. */
async function sendAuthCode(pending, ip) {
  if (!mayCountCode(normalizeContact(pending.contact), ip)) {
    throw new Error('تعداد درخواست کد زیاد است؛ کمی بعد دوباره امتحان کن')
  }
  const code = String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0')
  if (pending.purpose !== 'reset' || pending.userId) {
    if (pending.channel === 'sms') await sendCodeSms(mobileOf(pending.contact), code)
    else await sendCodeEmail(pending.contact, code, pending.purpose)
    pending.codeHash = hashCode(pending.id, code)
  }
  pending.codeExpiresAt = Date.now() + CODE_TTL_MS
  pending.tries = 0
  pending.sentAt = Date.now()
}

function dropExpiredCodes() {
  const now = Date.now()
  for (const entries of Object.values(codesSent)) {
    for (const [key, times] of entries) if (now - times.at(-1) >= HOUR_MS) entries.delete(key)
  }
  for (const [id, p] of pendingCodes) if (now > p.expiresAt) pendingCodes.delete(id)
}

/** What the app is told while the member waits for its code. */
const pendingForApp = (p) => ({
  pendingId: p.id,
  channel: p.channel,
  to: maskContact(p.contact, p.channel),
  codeLength: CODE_DIGITS,
  resendInSeconds: Math.max(0, Math.ceil((p.sentAt + RESEND_AFTER_MS - Date.now()) / 1000)),
})

function contactTaken(db, contact) {
  const key = normalizeContact(contact)
  return (db.users || []).some((u) => normalizeContact(u.contact) === key)
}

/** Makes the account (the contact confirmed, or needing no code) and answers as sign-up always has. */
async function createAccount(res, db, { name, contact, passwordHash, verified, inviteCode }) {
  const now = new Date().toISOString()
  const user = {
    id: randomUUID(),
    name,
    contact,
    passwordHash,
    token: makeToken(),
    autoCreated: false,
    createdAt: now,
    lastLoginAt: now,
    // A new member starts with no points (xp.js).
    xp: 0,
    ...(verified ? { contactVerifiedAt: now } : {}),
    ...(verified && mobileOf(contact) ? { verifiedMobile: mobileOf(contact) } : {}),
  }
  if (!Array.isArray(db.users)) db.users = []
  giveInviteCode(db, user)
  // Signed up with someone's invite code: they get the invite's points, once the account exists. Looked up again
  // here, as the code was checked before a sign-up code was sent and its owner may be gone since.
  const inviter = inviteCode ? inviterByCode(db, inviteCode) : null
  db.users.unshift(user)
  if (inviter) recordInvite(db, inviter, user, now)
  if (!(await stored(res, db))) return
  res.status(201).json({ user: publicUser(user, findUserProfile(db, user.id), db), token: user.token })
}

app.post('/api/auth/register', async (req, res) => {
  const db = loadDb()
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : ''
  const contact = latinContact(req.body?.contact)
  const password = latinPassword(req.body?.password)

  if (name.length < 2) return res.status(400).json({ error: 'نام را وارد کنید' })
  if (!isValidContact(contact)) {
    return res.status(400).json({ error: 'ایمیل یا شماره تماس معتبر وارد کنید' })
  }
  if (password.length < 4) return res.status(400).json({ error: 'رمز حداقل ۴ کاراکتر باشد' })
  if (contactTaken(db, contact)) {
    return res.status(400).json({ error: 'این ایمیل/شماره قبلاً ثبت شده؛ وارد شوید' })
  }
  // An invite code is optional (product owner, 2026-11-24); one that belongs to nobody stops the sign-up, so a
  // mistyped code can be put right instead of quietly giving nobody the invite.
  const inviteCode = normalizeInviteCode(latinKeys(String(req.body?.inviteCode || '')))
  if (inviteCode && !inviterByCode(db, inviteCode)) {
    return res.status(400).json({ error: 'کد دعوت معتبر نیست', code: 'BAD_INVITE_CODE' })
  }

  const channel = codeChannel(contact)
  if (!contact.includes('@') && !mobileOf(contact)) {
    return res.status(400).json({ error: 'شماره موبایل ایران یا ایمیل معتبر وارد کن' })
  }
  if (mobileOf(contact) && !channel) {
    return res.status(503).json({ error: 'پیامک در دسترس نیست؛ با ایمیل ثبت‌نام کن یا کمی بعد دوباره تلاش کن' })
  }
  if (!channel) {
    return createAccount(res, db, { name, contact, passwordHash: hashPassword(password), verified: false, inviteCode })
  }

  return beginVerification(req, res, {
    purpose: 'register', name, contact, passwordHash: hashPassword(password), inviteCode, channel,
  })
})

async function beginVerification(req, res, fields) {
  dropExpiredCodes()
  const pending = { ...fields, id: randomUUID(), expiresAt: Date.now() + PENDING_TTL_MS }
  try {
    await sendAuthCode(pending, requestIp(req))
  } catch (error) {
    console.error(`Verification code (${pending.channel}) failed: ${error.message}`)
    const tooMany = error.message.startsWith('تعداد')
    return res.status(tooMany ? 429 : 502).json({
      error: tooMany ? error.message : 'فرستادن کد تایید ناموفق بود؛ کمی بعد دوباره امتحان کن',
    })
  }
  // Replace earlier SMS challenges and earlier reset emails for the same contact.
  if (pending.channel === 'sms' || pending.purpose === 'reset') {
    for (const [id, previous] of pendingCodes) {
      if (previous.channel === pending.channel && (pending.channel === 'sms' || previous.purpose === 'reset') &&
          normalizeContact(previous.contact) === normalizeContact(pending.contact)) {
        pendingCodes.delete(id)
      }
    }
  }
  pendingCodes.set(pending.id, pending)
  res.status(202).json({ verify: pendingForApp(pending) })
}

app.post('/api/auth/:purpose/verify', async (req, res) => {
  dropExpiredCodes()
  const pending = pendingCodes.get(String(req.body?.pendingId || ''))
  if (!pending || pending.purpose !== req.params.purpose) {
    return res.status(410).json({ error: 'زمان تأیید تمام شد؛ از ابتدا شروع کن' })
  }
  // Persian (۰–۹) and Arabic (٠–٩) digits count as the same digits; anything else typed is ignored.
  const code = String(req.body?.code || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
  if (pending.sending) return res.status(409).json({ error: 'کد تازه در حال ارسال است' })
  if (Date.now() > pending.codeExpiresAt) return res.status(400).json({ error: 'کد منقضی شده؛ کد تازه بگیر' })
  if (pending.tries >= CODE_TRIES) return res.status(429).json({ error: 'تلاش زیاد بود؛ کد تازه بگیر' })
  const newPassword = pending.purpose === 'reset' ? latinPassword(req.body?.newPassword) : ''
  if (pending.purpose === 'reset' && (newPassword.trim().length < 8 || newPassword.length > 128)) {
    return res.status(400).json({ error: 'رمز جدید باید بین ۸ تا ۱۲۸ کاراکتر باشد' })
  }
  pending.tries += 1
  if (hashCode(pending.id, code) !== pending.codeHash) {
    return res.status(400).json({ error: 'کد درست نیست', triesLeft: CODE_TRIES - pending.tries })
  }
  pendingCodes.delete(pending.id)
  const db = loadDb()
  if (pending.purpose === 'login' || pending.purpose === 'reset') {
    const users = matchingContacts(db, pending.contact)
    const user = users[0]
    if (users.length !== 1 || user.id !== pending.userId || user.passwordHash !== pending.passwordHash ||
        user.token !== pending.previousToken) {
      return res.status(410).json({ error: 'اطلاعات حساب تغییر کرده؛ دوباره وارد شو' })
    }
    if (pending.purpose === 'reset') user.passwordHash = hashPassword(newPassword)
    if (pending.channel === 'sms') user.verifiedMobile = pending.contact
    user.contactVerifiedAt = new Date().toISOString()
    return finishLogin(db, user, res)
  }
  // Someone else may have signed up with this contact meanwhile.
  if (contactTaken(db, pending.contact)) {
    return res.status(400).json({ error: 'این ایمیل/شماره قبلاً ثبت شده؛ وارد شوید' })
  }
  return createAccount(res, db, { ...pending, verified: true })
})

app.post('/api/auth/:purpose/resend', async (req, res) => {
  dropExpiredCodes()
  const pending = pendingCodes.get(String(req.body?.pendingId || ''))
  if (!pending || pending.purpose !== req.params.purpose) {
    return res.status(410).json({ error: 'زمان تأیید تمام شد؛ از ابتدا شروع کن' })
  }
  if (pending.sending || Date.now() - pending.sentAt < RESEND_AFTER_MS) {
    return res.status(429).json({ error: 'کمی صبر کن، بعد دوباره کد بگیر', verify: pendingForApp(pending) })
  }
  pending.sending = true
  try {
    await sendAuthCode(pending, requestIp(req))
  } catch (error) {
    console.error(`Verification code resend (${pending.channel}) failed: ${error.message}`)
    const tooMany = error.message.startsWith('تعداد')
    return res.status(tooMany ? 429 : 502).json({
      error: tooMany ? error.message : 'فرستادن کد تایید ناموفق بود؛ کمی بعد دوباره امتحان کن',
    })
  } finally {
    pending.sending = false
  }
  res.json({ verify: pendingForApp(pending) })
})

function matchingContacts(db, contact) {
  const key = normalizeContact(contact)
  return (db.users || []).filter((u) => normalizeContact(u.contact) === key)
}

function passwordMatch(user, value) {
  const sent = typeof value === 'string' ? value : ''
  const password = latinKeys(sent)
  // The password as typed, in Latin keys; else as an older page sent it, or in the Persian letters or digits it
  // was saved with before the fields turned Persian keys into Latin ones (2026-11-24).
  const spellings = user?.passwordHash ? [password, sent, ...persianSpellings(password)] : []
  const matched = spellings.find((p) => user.passwordHash === hashPassword(p))
  return { password, matched }
}

app.post('/api/auth/login/sms', async (req, res) => {
  if (!smsAuthEnabled()) return res.status(503).json({ error: 'پیامک در دسترس نیست؛ با رمز وارد شو' })
  const mobile = mobileOf(latinContact(req.body?.contact))
  if (!mobile) return res.status(400).json({ error: 'شماره موبایل ایران را وارد کن' })
  const users = matchingContacts(loadDb(), mobile)
  if (users.length !== 1 || !users[0].passwordHash) {
    return res.status(400).json({ error: 'ورود پیامکی برای این شماره فعال نیست؛ با رمز وارد شو یا ثبت‌نام کن' })
  }
  const user = users[0]
  // Prove control on every SMS login, including the first one for a legacy account.
  return beginVerification(req, res, {
    purpose: 'login', contact: mobile, channel: 'sms', userId: user.id,
    passwordHash: user.passwordHash, previousToken: user.token,
  })
})

app.post('/api/auth/reset', async (req, res) => {
  const contact = normalizeContact(latinContact(req.body?.contact))
  if (!mobileOf(contact) && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(contact)) {
    return res.status(400).json({ error: 'شماره موبایل ایران یا ایمیل معتبر وارد کن' })
  }
  const channel = codeChannel(contact)
  if (!channel) return res.status(503).json({ error: 'ارسال کد در دسترس نیست؛ کمی بعد دوباره امتحان کن' })
  const users = matchingContacts(loadDb(), contact)
  const user = users.length === 1 && users[0].passwordHash ? users[0] : null
  return beginVerification(req, res, {
    purpose: 'reset', contact: channel === 'email' && user ? user.contact.trim() : contact, channel,
    userId: user?.id, passwordHash: user?.passwordHash, previousToken: user?.token,
  })
})

app.post('/api/auth/login', async (req, res) => {
  const db = loadDb()
  const contact = latinContact(req.body?.contact).toLowerCase()
  const users = matchingContacts(db, contact)
  // Preserve exact password access if older accounts share a normalized number.
  const user = users.length === 1 ? users[0] : users.find((u) => latinContact(u.contact).toLowerCase() === contact)
  const { password, matched } = passwordMatch(user, req.body?.password)
  if (matched === undefined) return res.status(401).json({ error: 'ایمیل/شماره یا رمز اشتباه است' })
  if (matched !== password) user.passwordHash = hashPassword(password)
  return finishLogin(db, user, res)
})

async function finishLogin(db, user, res) {
  user.token = makeToken()
  user.lastLoginAt = new Date().toISOString()
  if (!(await stored(res, db))) return
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db), token: user.token })
}

app.get('/api/auth/me', (req, res) => {
  const db = loadDb()
  const user = findUserByToken(db, req.headers['x-user-token'])
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db) })
})

app.patch('/api/me', requireUser, requireClubAccess, async (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })

  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
    user.name = req.body.name.trim().slice(0, 40)
    for (const p of findUserProfiles(db, user.id)) p.name = user.name
  }

  if (typeof req.body?.contact === 'string') {
    const contact = latinContact(req.body.contact)
    if (!isValidContact(contact)) {
      return res.status(400).json({ error: 'ایمیل یا شماره تماس معتبر وارد کنید' })
    }
    const key = normalizeContact(contact)
    const taken = (db.users || []).some(
      (u) => u.id !== user.id && normalizeContact(u.contact) === key,
    )
    if (taken) return res.status(400).json({ error: 'این ایمیل/شماره قبلاً ثبت شده' })
    if (key !== normalizeContact(user.contact)) {
      delete user.verifiedMobile
      delete user.contactVerifiedAt
    }
    user.contact = contact
    for (const p of findUserProfiles(db, user.id)) p.contact = contact
  }

  if (typeof req.body?.smsNotifications === 'boolean') user.smsNotifications = req.body.smsNotifications

  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (req.body.password.length < 4) {
      return res.status(400).json({ error: 'رمز حداقل ۴ کاراکتر باشد' })
    }
    user.passwordHash = hashPassword(latinPassword(req.body.password))
  }

  if (!(await stored(res, db))) return
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db) })
})

app.get('/api/me/profiles', requireUser, requireClubAccess, (req, res) => {
  const db = loadDb()
  const profiles = findUserProfiles(db, req.user.id).sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  )
  res.json({
    user: publicUser(req.user, profiles[0] || null, db),
    profiles,
  })
})

/** "Others with your skill" is emailed once there are at least this many other members with it. */
const SIMILAR_SKILL_MIN_PEOPLE = 2

app.post('/api/me/profiles', requireUser, requireClubAccess, (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })

  if (!user.contact || !user.passwordHash) {
    return res.status(403).json({ error: 'اول پروفایلت را تکمیل کن، بعد مهارت جدید اضافه کن' })
  }

  const skillId = typeof req.body?.skillId === 'string' ? req.body.skillId : ''
  const skillDef = skillCatalog.find((s) => s.id === skillId)
  if (!skillDef) return res.status(400).json({ error: 'مهارت معتبر نیست' })

  const existing = findUserProfiles(db, user.id)
  if (existing.some((p) => p.skillId === skillDef.id)) {
    return res.status(400).json({ error: 'این مهارت را قبلاً ثبت کرده‌ای' })
  }

  const answers = {}
  for (const q of skillDef.questions) {
    const raw = req.body?.answers?.[q.id]
    const value = typeof raw === 'string' ? raw.trim().slice(0, 200) : ''
    if (value.length < 2) {
      return res.status(400).json({ error: `پاسخ «${q.label}» ناقص است` })
    }
    answers[q.id] = value
  }

  const avatar = buildAvatar(skillDef, user.name)
  const profile = {
    id: randomUUID(),
    userId: user.id,
    name: user.name,
    contact: user.contact || '',
    skillId: skillDef.id,
    skillName: skillDef.name,
    avatar,
    answers,
    profileComplete: true,
    approved: true,
    createdAt: new Date().toISOString(),
  }
  if (!Array.isArray(db.profiles)) db.profiles = []
  db.profiles.unshift(profile)
  user.avatar = avatar
  user.skillId = skillDef.id
  user.skillName = skillDef.name
  // Others with the same skill: told once per skill, when there are a few of them (no names in the email).
  const peers = new Set(
    (db.profiles || []).filter((p) => p.skillId === skillDef.id && p.userId && p.userId !== user.id).map((p) => p.userId),
  )
  const told = Array.isArray(user.similarSkillEmails) ? user.similarSkillEmails : []
  const tellSimilar = peers.size >= SIMILAR_SKILL_MIN_PEOPLE && !told.includes(skillDef.id)
  if (tellSimilar) user.similarSkillEmails = [...told, skillDef.id]
  saveDb(db)
  if (tellSimilar) notifyMember(user, 'similarSkills', { skill: skillDef.name })
  res.status(201).json({
    profile,
    user: publicUser(user, profile, db),
  })
})

app.patch('/api/me/profiles/:id', requireUser, requireClubAccess, (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })

  const profile = (db.profiles || []).find(
    (p) => p.id === req.params.id && p.userId === user.id,
  )
  if (!profile) return res.status(404).json({ error: 'پروفایل پیدا نشد' })

  const skillDef = skillCatalog.find((s) => s.id === profile.skillId)
  if (!skillDef) return res.status(400).json({ error: 'مهارت پروفایل معتبر نیست' })

  if (req.body?.answers && typeof req.body.answers === 'object') {
    const answers = { ...(profile.answers || {}) }
    for (const q of skillDef.questions) {
      if (typeof req.body.answers[q.id] !== 'string') continue
      const value = req.body.answers[q.id].trim().slice(0, 200)
      if (value.length < 2) {
        return res.status(400).json({ error: `پاسخ «${q.label}» ناقص است` })
      }
      answers[q.id] = value
    }
    profile.answers = answers
  }

  profile.updatedAt = new Date().toISOString()
  saveDb(db)
  res.json({
    profile,
    user: publicUser(user, profile, db),
  })
})

app.delete('/api/me/profiles/:id', requireUser, requireClubAccess, (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })

  const before = (db.profiles || []).length
  db.profiles = (db.profiles || []).filter(
    (p) => !(p.id === req.params.id && p.userId === user.id),
  )
  if (db.profiles.length === before) return res.status(404).json({ error: 'پروفایل پیدا نشد' })

  const next = findUserProfile(db, user.id)
  if (next) {
    user.skillId = next.skillId
    user.skillName = next.skillName
    user.avatar = next.avatar || user.avatar
  } else {
    user.skillId = null
    user.skillName = null
  }
  saveDb(db)
  res.json({ ok: true, user: publicUser(user, next, db) })
})

app.delete('/api/me', requireUser, async (req, res) => {
  const db = loadDb()
  const userId = req.user.id
  const user = (db.users || []).find((u) => u.id === userId)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })

  db.profiles = (db.profiles || []).filter((p) => p.userId !== userId)
  db.proposals = (db.proposals || []).filter(
    (p) => p.fromUserId !== userId && p.toUserId !== userId,
  )
  db.projects = (db.projects || [])
    .filter((p) => p.ownerId !== userId)
    .map((project) => ({
      ...project,
      members: (project.members || []).filter((m) => m.userId !== userId),
      invites: (project.invites || []).filter((i) => i.toUserId !== userId),
    }))
  // Their chats go with them, for both people (product owner, 2026-11-23): each conversation and every message
  // in it. The files those messages held are deleted once this is saved.
  const chats = (db.conversations || []).filter((c) => (c.userIds || []).includes(userId))
  db.conversations = (db.conversations || []).filter((c) => !(c.userIds || []).includes(userId))
  const chatFiles = chats.flatMap((c) =>
    (c.messages || []).map((m) => m.media?.id || m.voice?.id || m.file?.id).filter(Boolean),
  )
  // Someone else's block of this account has nothing left to keep apart.
  for (const other of db.users || []) {
    if (Array.isArray(other.blocked)) other.blocked = other.blocked.filter((b) => b.userId !== userId)
  }
  // What they sent for missions goes with them, screenshots too.
  const missionFiles = (db.missionSubmissions || []).filter((s) => s.userId === userId).map((s) => s.photo?.id)
  db.missionSubmissions = (db.missionSubmissions || []).filter((s) => s.userId !== userId)
  db.users = (db.users || []).filter((u) => u.id !== userId)
  if (!(await stored(res, db))) return
  dropUnnamedMedia(db, [user.photo?.id, ...chatFiles, ...missionFiles].filter(Boolean))
  // The other person's chats list (and the chat, if open) reads itself again and finds it gone.
  for (const chat of chats) notifyConversation(chat, null)
  disconnectUser(userId)
  res.json({ ok: true })
})

/** A profile photo: the browser sends a square JPEG of at most PHOTO_SIDE pixels (no location or camera details). */
const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024

// Choosing a profile photo: the body is the picture itself. It replaces any earlier one, whose file is deleted.
app.put(
  '/api/me/photo',
  requireUser,
  express.raw({ type: () => true, limit: PROFILE_PHOTO_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const user = userById(db, req.user.id)
    if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })
    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffMedia(body)
    if (!mime || !mime.startsWith('image/')) return res.status(400).json({ error: 'فقط عکس (JPEG، PNG، WebP) می‌شود گذاشت' })
    if (!mayStore(user.id, body.length)) {
      return res.status(429).json({ error: 'امروز بیش از حد فایل فرستاده‌ای؛ فردا دوباره امتحان کن' })
    }
    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing a profile photo failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره عکس ممکن نشد' })
    }
    const previous = user.photo?.id
    user.photo = { id, mime, size: body.length, updatedAt: new Date().toISOString() }
    if (!(await stored(res, db))) return
    if (previous) dropUnnamedMedia(db, [previous])
    res.json({ user: publicUser(user, null, db) })
  },
)

// Removing the profile photo: the first skill's icon (or the plain person) comes back.
app.delete('/api/me/photo', requireUser, async (req, res) => {
  const db = loadDb()
  const user = userById(db, req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })
  const previous = user.photo?.id
  delete user.photo
  if (!(await stored(res, db))) return
  if (previous) dropUnnamedMedia(db, [previous])
  res.json({ user: publicUser(user, null, db) })
})

// A member's profile photo, for anyone signed in (profiles are shown only to members). The address is the photo's
// own random id, which changes with every new photo.
app.get('/api/avatars/:id', requireUser, (req, res) => {
  const db = loadDb()
  const owner = (db.users || []).find((u) => u.photo?.id === req.params.id)
  const file = owner ? mediaPath(owner.photo) : null
  if (!file) return res.status(404).json({ error: 'عکس پیدا نشد' })
  res.set('Cache-Control', 'private, max-age=31536000, immutable')
  res.type(owner.photo.mime)
  res.sendFile(file)
})

// ---------- Blocking and reporting (safety.js) ----------

/** The people I blocked, for settings › blocked: name and picture, when. */
function blockedList(db, user) {
  return blockedByMe(user)
    .map((b) => {
      const other = userById(db, b.userId)
      return other ? { id: other.id, name: other.name, avatar: avatarFor(db, other), at: b.at } : null
    })
    .filter(Boolean)
}

app.get('/api/social/blocks', requireUser, (req, res) => {
  const db = loadDb()
  res.json({ blocked: blockedList(db, userById(db, req.user.id)) })
})

app.post('/api/social/blocks', requireUser, async (req, res) => {
  const db = loadDb()
  const me = userById(db, req.user.id)
  const userId = typeof req.body?.userId === 'string' ? req.body.userId : ''
  if (!userById(db, userId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  if (userId === me.id) return res.status(400).json({ error: 'نمی‌توانی خودت را مسدود کنی' })
  if (!blockedByMe(me).some((b) => b.userId === userId)) {
    me.blocked = [...blockedByMe(me), { userId, at: new Date().toISOString() }]
    if (!(await stored(res, db))) return
  }
  res.json({ blocked: blockedList(db, me) })
})

app.delete('/api/social/blocks/:userId', requireUser, async (req, res) => {
  const db = loadDb()
  const me = userById(db, req.user.id)
  me.blocked = blockedByMe(me).filter((b) => b.userId !== req.params.userId)
  if (!(await stored(res, db))) return
  res.json({ blocked: blockedList(db, me) })
})

/** How many reports one member may send in a day. */
const REPORTS_PER_DAY = 20

// A report about another member: a reason from REPORT_REASONS, what they wrote, and (from a message) that message.
// With `block`, the member is blocked in the same step.
app.post('/api/social/reports', requireUser, async (req, res) => {
  const db = loadDb()
  const me = userById(db, req.user.id)
  const target = userById(db, typeof req.body?.userId === 'string' ? req.body.userId : '')
  if (!target) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  if (target.id === me.id) return res.status(400).json({ error: 'نمی‌توانی خودت را گزارش کنی' })
  const reason = REPORT_REASONS[req.body?.reason] ? req.body.reason : null
  if (!reason) return res.status(400).json({ error: 'دلیل گزارش را انتخاب کن' })
  const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 1000) : ''
  if (reason === 'other' && details.length < 3) return res.status(400).json({ error: 'کمی توضیح بده چه اتفاقی افتاده' })
  const dayAgo = Date.now() - 24 * 3600_000
  const recent = (db.reports || []).filter((r) => r.fromUserId === me.id && new Date(r.createdAt).getTime() > dayAgo)
  if (recent.length >= REPORTS_PER_DAY) return res.status(429).json({ error: 'امروز بیش از حد گزارش فرستاده‌ای' })

  // The message reported, as it is now (a later edit or delete does not change what the staff see).
  let message = null
  if (typeof req.body?.messageId === 'string') {
    const conv = (db.conversations || []).find((c) => c.key === conversationKey(me.id, target.id))
    const found = conv?.messages.find((m) => m.id === req.body.messageId && m.fromUserId === target.id)
    if (found) {
      message = {
        id: found.id,
        type: found.type,
        text: found.text || '',
        createdAt: found.createdAt,
        ...(found.media || found.voice || found.file
          ? { attachment: found.media?.kind || (found.voice ? 'voice' : 'file') }
          : {}),
      }
    }
  }
  const report = {
    id: randomUUID(),
    fromUserId: me.id,
    fromName: me.name,
    aboutUserId: target.id,
    aboutName: target.name,
    reason,
    details,
    message,
    status: 'new',
    createdAt: new Date().toISOString(),
  }
  db.reports = [report, ...(db.reports || [])]
  if (req.body?.block === true && !blockedByMe(me).some((b) => b.userId === target.id)) {
    me.blocked = [...blockedByMe(me), { userId: target.id, at: report.createdAt }]
  }
  if (!(await stored(res, db))) return
  res.status(201).json({ ok: true, blocked: blockedList(db, me) })
})

// Staff: the reports, newest first, with how many each member has received.
app.get('/api/admin/reports', requireAdmin, (req, res) => {
  const db = loadDb()
  const counts = {}
  for (const r of db.reports || []) counts[r.aboutUserId] = (counts[r.aboutUserId] || 0) + 1
  const reports = (db.reports || []).map((r) => ({
    ...r,
    reasonLabel: REPORT_REASONS[r.reason] || r.reason,
    aboutCount: counts[r.aboutUserId] || 0,
    aboutContact: userById(db, r.aboutUserId)?.contact || '',
  }))
  res.json({ reports })
})

app.patch('/api/admin/reports/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const report = (db.reports || []).find((r) => r.id === req.params.id)
  if (!report) return res.status(404).json({ error: 'گزارش پیدا نشد' })
  if (!['new', 'reviewed'].includes(req.body?.status)) return res.status(400).json({ error: 'وضعیت نامعتبر' })
  report.status = req.body.status
  if (typeof req.body?.staffNote === 'string') report.staffNote = req.body.staffNote.trim().slice(0, 500)
  report.reviewedAt = new Date().toISOString()
  if (!(await stored(res, db))) return
  res.json({ report })
})

app.post('/api/auth/logout', async (req, res) => {
  const db = loadDb()
  const user = findUserByToken(db, req.headers['x-user-token'])
  if (user) {
    user.token = makeToken()
    if (!(await stored(res, db))) return
    disconnectUser(user.id)
  }
  res.json({ ok: true })
})

app.get('/api/profiles', requireUser, (req, res) => {
  const db = loadDb()
  let dirty = false
  let profiles = (db.profiles || []).map((p) => {
    if (p.avatar) return p
    const skillDef = skillCatalog.find((s) => s.id === p.skillId)
    if (!skillDef) return p
    dirty = true
    return { ...p, avatar: buildAvatar(skillDef, p.name) }
  })
  if (dirty) {
    db.profiles = profiles
    for (const p of profiles) {
      if (!p.avatar || !p.userId) continue
      const user = (db.users || []).find((u) => u.id === p.userId)
      if (user && !user.avatar) user.avatar = p.avatar
    }
    saveDb(db)
  }

  const myProfiles = findUserProfiles(db, req.user.id)
  const myProfile = myProfiles[0] || null
  const mySkillIds = myProfiles.map((p) => p.skillId).filter(Boolean)
  const mySkillId = mySkillIds[0] || req.user.skillId || null
  const mySkillNames = myProfiles.map((p) => p.skillName).filter(Boolean)

  // Nobody blocked, either way, shows among the skills.
  const hidden = hiddenFrom(db, req.user.id)
  profiles = profiles.filter((p) => !hidden.has(p.userId))

  // فقط پروفایل‌های تکمیل‌شده در لیست دسته هستند (از جمله خودت بعد از تکمیل)
  profiles = profiles.filter((p) => {
    const isSelf = p.userId === req.user.id
    const completed =
      p.profileComplete === true ||
      (p.profileComplete == null &&
        p.approved !== false &&
        Object.keys(p.answers || {}).length > 0)

    if (isSelf) return completed
    return p.approved !== false && p.profileComplete !== false
  })

  // راه ارتباطی فقط بعد از عضویت در پروژه؛ اینجا همیشه مخفی
  // زمان آخرین ورود فقط برای اکانت تکمیل‌شده
  profiles = profiles.map((p) => {
    const owner = p.userId ? (db.users || []).find((u) => u.id === p.userId) : null
    const lastLoginAt = owner?.lastLoginAt || owner?.createdAt || null
    // A member's chosen photo stands for them on each of their skills too.
    const avatar = owner?.photo?.id ? { ...(p.avatar || {}), photo: owner.photo.id } : p.avatar
    return { ...p, avatar, contact: '', lastLoginAt }
  })

  res.json({
    profiles,
    // The member's own skills, for the page's filters. (It was also where a limited account's rules were
    // sent; there are no limited accounts any more.)
    access: {
      skillId: mySkillId,
      skillName: myProfile?.skillName || req.user.skillName || null,
      skillIds: mySkillIds,
      skillNames: mySkillNames,
    },
  })
})

// The people in سرگرمی (games): every member except the one asking and anyone a block keeps apart from them,
// with or without a skill profile, approved or not (product owner, 2026-11-22). Skills are shown when there are some.
app.get('/api/fun/people', requireUser, (req, res) => {
  const db = loadDb()
  const hidden = hiddenFrom(db, req.user.id)
  const people = (db.users || [])
    .filter((u) => u.id !== req.user.id && !hidden.has(u.id) && !u.bot)
    .map((u) => {
      const profiles = findUserProfiles(db, u.id)
      return {
        userId: u.id,
        name: u.name || profiles[0]?.name || 'کاربر',
        avatar: avatarFor(db, u),
        skills: [...new Set(profiles.map((p) => p.skillName).filter(Boolean))],
        // Shown under the name on the games page while they are not online (as a chat shows it).
        lastSeenAt: u.lastSeenAt || null,
      }
    })
  // The computer is offered apart from the people, at the top of the games page (bot.js).
  res.json({ people, computerId: BOT_ID })
})

// A one-player game's score: only a better one is kept, as the member's best; the answer is the member as they
// now are.
app.put('/api/me/solo-best', requireUser, async (req, res) => {
  const db = loadDb()
  const user = userById(db, req.user.id)
  const error = keepSoloBest(user, String(req.body?.game || ''), Number(req.body?.score))
  if (error) return res.status(400).json({ error })
  if (!(await stored(res, db))) return
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db) })
})

// The balance game's time, as the page sent it before the other one-player games came (a page opened before that
// release still sends it here).
app.put('/api/me/balance-best', requireUser, async (req, res) => {
  const db = loadDb()
  const user = userById(db, req.user.id)
  const error = keepSoloBest(user, 'balance', Number(req.body?.ms))
  if (error) return res.status(400).json({ error: 'زمان نامعتبر است' })
  if (!(await stored(res, db))) return
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db) })
})

// How hard the computer plays against me (product owner, 2026-11-25): easy, medium or hard (bot.js). Read at
// each of its moves, so it holds from the next move, in a game already running too.
app.put('/api/me/bot-level', requireUser, async (req, res) => {
  const db = loadDb()
  const level = req.body?.level
  if (!BOT_LEVELS.includes(level)) return res.status(400).json({ error: 'سطح نامعتبر است' })
  const user = userById(db, req.user.id)
  user.botLevel = level
  if (!(await stored(res, db))) return
  res.json({ user: publicUser(user, findUserProfile(db, user.id), db) })
})

// The leaderboard (product owner, 2026-11-24): the ten members with the most XP, and where I stand (xp.js).
// Anyone a block keeps apart from me is left out, as everywhere else.
app.get('/api/leaderboard', requireUser, (req, res) => {
  res.set('Cache-Control', 'no-store')
  const db = loadDb()
  const present = (u) => ({ userId: u.id, name: u.name || 'کاربر', avatar: avatarFor(db, u), me: u.id === req.user.id })
  res.json(leaderboard(db, req.user.id, hiddenFrom(db, req.user.id), present))
})

// The games waiting for my move (product owner, 2026-11-24): the games page shows a card for each, "your turn in
// <game> with <person>", the most recently moved first. Only games with people: the computer answers at once, so
// an unfinished game with it would always be "my turn". Chats with someone either of us blocked, and chats I
// deleted, are left out, as on the chats list.
app.get('/api/fun/turns', requireUser, (req, res) => {
  const db = loadDb()
  const myId = req.user.id
  const hidden = hiddenFrom(db, myId)
  const turns = []
  for (const conv of db.conversations || []) {
    if (!(conv.userIds || []).includes(myId) || hiddenFromList(conv, myId)) continue
    const peerId = conv.userIds.find((id) => id !== myId)
    if (!peerId || peerId === BOT_ID || hidden.has(peerId)) continue
    for (const message of latestGames(visibleMessages(conv, myId))) {
      if (!awaitsMove(message.game, myId)) continue
      const kind = gameKind(message.game)
      turns.push({
        gameId: message.game.id,
        kind,
        gameName: GAME_NAMES[kind] || 'بازی',
        peer: peerPreview(db, peerId),
        at: message.updatedAt || conv.updatedAt || message.createdAt,
      })
    }
  }
  turns.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  res.json({ turns })
})

app.get('/api/proposals', requireUser, (req, res) => {
  const db = loadDb()
  const mine = (db.proposals || []).filter(
    (p) => p.toUserId === req.user.id || p.fromUserId === req.user.id,
  )
  const received = mine.filter(
    (p) => p.toUserId === req.user.id && p.approved !== false,
  )
  const sent = mine.filter((p) => p.fromUserId === req.user.id)
  // A proposal carries its sender's contact for staff; members never get it.
  const bare = (p) => ({ ...p, fromContact: '' })
  res.json({ received: received.map(bare), sent: sent.map(bare) })
})

app.post('/api/proposals', requireUser, (req, res) => {
  const db = loadDb()
  const toProfileId = typeof req.body?.toProfileId === 'string' ? req.body.toProfileId : ''
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 500) : ''

  if (message.length < 5) {
    return res.status(400).json({ error: 'متن پیشنهاد حداقل ۵ کاراکتر باشد' })
  }

  const target = (db.profiles || []).find((p) => p.id === toProfileId)
  if (!target) return res.status(404).json({ error: 'پروفایل پیدا نشد' })
  if (!target.userId) {
    return res.status(400).json({ error: 'این پروفایل هنوز اکانت ندارد' })
  }
  if (target.userId === req.user.id) {
    return res.status(400).json({ error: 'نمی‌توانی به خودت پیشنهاد بدهی' })
  }
  if (blockBetween(db, req.user.id, target.userId)) return res.status(403).json({ error: 'این کاربر در دسترس نیست', code: 'BLOCKED' })

  const existing = (db.proposals || []).find(
    (p) =>
      p.fromUserId === req.user.id &&
      p.toProfileId === target.id &&
      p.status !== 'declined',
  )
  if (existing) {
    return res.status(400).json({ error: 'قبلاً به این نفر پیشنهاد داده‌ای؛ می‌تونی ویرایشش کنی' })
  }

  const fromProfile = (db.profiles || []).find((p) => p.userId === req.user.id)

  const proposal = {
    id: randomUUID(),
    fromUserId: req.user.id,
    fromName: req.user.name,
    fromContact: req.user.contact,
    fromSkillName: fromProfile?.skillName || null,
    fromAvatar: avatarFor(db, req.user.id) || fromProfile?.avatar || null,
    toUserId: target.userId,
    toProfileId: target.id,
    toName: target.name,
    toSkillName: target.skillName || null,
    message,
    status: 'new',
    approved: true,
    createdAt: new Date().toISOString(),
  }

  if (!Array.isArray(db.proposals)) db.proposals = []
  db.proposals.unshift(proposal)

  if (!Array.isArray(target.proposals)) target.proposals = []
  target.proposals.unshift(proposal.id)

  pushChatMessage(db, req.user.id, target.userId, {
    type: 'card',
    card: {
      kind: 'collab_proposal',
      refId: proposal.id,
      title: `پیشنهاد همکاری${proposal.toSkillName ? ` · ${proposal.toSkillName}` : ''}`,
      message: proposal.message,
      status: proposal.status,
    },
  })

  saveDb(db)
  notifyMember(userById(db, target.userId), 'collabRequest', {
    fromName: req.user.name,
    skill: proposal.toSkillName,
  })
  res.status(201).json({ proposal })
})

app.patch('/api/proposals/:id', requireUser, (req, res) => {
  const db = loadDb()
  const proposal = (db.proposals || []).find((p) => p.id === req.params.id)
  if (!proposal) return res.status(404).json({ error: 'پیشنهاد پیدا نشد' })

  const isRecipient = proposal.toUserId === req.user.id
  const isSender = proposal.fromUserId === req.user.id
  if (!isRecipient && !isSender) {
    return res.status(403).json({ error: 'دسترسی غیرمجاز' })
  }

  if (isSender && typeof req.body?.message === 'string') {
    if (proposal.status === 'accepted' || proposal.status === 'declined') {
      return res.status(400).json({ error: 'این پیشنهاد دیگر قابل ویرایش نیست' })
    }
    const message = req.body.message.trim().slice(0, 500)
    if (message.length < 5) {
      return res.status(400).json({ error: 'متن پیشنهاد حداقل ۵ کاراکتر باشد' })
    }
    proposal.message = message
    delete proposal.meetAt
    proposal.updatedAt = new Date().toISOString()
    saveDb(db)
    return res.json({ proposal })
  }

  if (!isRecipient) {
    return res.status(403).json({ error: 'دسترسی غیرمجاز' })
  }

  const status = req.body?.status
  const allowed = ['read', 'accepted', 'declined']
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' })
  }

  const newlyAccepted = status === 'accepted' && proposal.status !== 'accepted'
  proposal.status = status
  proposal.updatedAt = new Date().toISOString()
  updateCardStatus(db, 'collab_proposal', proposal.id, status)
  saveDb(db)
  if (newlyAccepted) notifyMember(userById(db, proposal.fromUserId), 'collabAccepted', { fromName: req.user.name })
  res.json({ proposal })
})

app.delete('/api/proposals/:id', requireUser, (req, res) => {
  const db = loadDb()
  const proposal = (db.proposals || []).find((p) => p.id === req.params.id)
  if (!proposal) return res.status(404).json({ error: 'پیشنهاد پیدا نشد' })
  if (proposal.fromUserId !== req.user.id) {
    return res.status(403).json({ error: 'فقط فرستنده می‌تواند پیشنهاد را حذف کند' })
  }

  db.proposals = (db.proposals || []).filter((p) => p.id !== req.params.id)
  saveDb(db)
  res.json({ ok: true })
})

// Members never see anything personal about each other through projects: no contact (email or phone) and no
// name, for owners, members, people invited and people asking to join. Only the skill is kept, and a member's
// own entries keep their own name. Ids stay, since the page needs them to tell its own entries apart; they say
// nothing about the person. Staff see everything through their own routes.
function withMemberContacts(db, project, viewerId) {
  const own = (id) => id === viewerId
  return {
    ...project,
    ownerName: own(project.ownerId) ? project.ownerName : '',
    ownerContact: '',
    members: (project.members || []).map((m) => ({ ...m, name: own(m.userId) ? m.name : '', contact: '' })),
    invites: (project.invites || [])
      .filter((i) => own(project.ownerId) || own(i.toUserId))
      .map((i) => ({ ...i, toName: own(i.toUserId) ? i.toName : '' })),
    joinRequests: own(project.ownerId)
      ? (project.joinRequests || []).map((r) => ({ ...r, fromName: '', fromContact: '' }))
      : [],
  }
}

app.get('/api/projects', requireUser, (req, res) => {
  const db = loadDb()
  // Projects owned by someone blocked (either way) are not shown, nor their requests to my projects.
  const hidden = hiddenFrom(db, req.user.id)
  const all = (db.projects || []).filter((p) => p.ownerId === req.user.id || !hidden.has(p.ownerId))
  const mine = all
    .filter((p) => p.ownerId === req.user.id)
    .map((p) => withMemberContacts(db, p, req.user.id))
  const invited = all
    .map((project) => {
      const invite = (project.invites || []).find(
        (i) =>
          i.toUserId === req.user.id &&
          (i.approved === true || i.approved === undefined),
      )
      if (!invite) return null
      // Owner always sees own project; invitee only sees approved projects
      if (project.ownerId !== req.user.id && project.approved === false) return null
      return { project: withMemberContacts(db, project, req.user.id), invite }
    })
    .filter(Boolean)
  const joined = all
    .filter(
      (p) =>
        p.ownerId !== req.user.id &&
        p.approved !== false &&
        (p.members || []).some((m) => m.userId === req.user.id),
    )
    .map((p) => withMemberContacts(db, p, req.user.id))

  const incomingRequests = all
    .filter((p) => p.ownerId === req.user.id)
    .flatMap((project) =>
      (project.joinRequests || [])
        .filter((r) => r.status === 'pending' && !hidden.has(r.fromUserId))
        .map((joinRequest) => ({
          project: withMemberContacts(db, project, req.user.id),
          joinRequest: { ...joinRequest, fromName: '', fromContact: '' },
        })),
    )
    .sort((a, b) =>
      String(b.joinRequest.createdAt).localeCompare(String(a.joinRequest.createdAt)),
    )

  const open = all
    .filter(
      (p) =>
        p.ownerId !== req.user.id &&
        p.approved !== false &&
        p.status === 'open' &&
        !(p.members || []).some((m) => m.userId === req.user.id),
    )
    .map((p) => {
      const myJoinRequest =
        (p.joinRequests || []).find((r) => r.fromUserId === req.user.id) || null
      return {
        id: p.id,
        ownerId: p.ownerId,
        ownerName: '',
        ownerContact: '',
        title: p.title,
        description: p.description,
        neededSkills: p.neededSkills || [],
        invites: [],
        joinRequests: [],
        members: (p.members || []).map((m) => ({
          userId: m.userId,
          name: '',
          role: m.role,
          joinedAt: m.joinedAt,
          contact: '',
        })),
        status: p.status,
        approved: p.approved,
        createdAt: p.createdAt,
        myJoinRequest: myJoinRequest
          ? {
              id: myJoinRequest.id,
              status: myJoinRequest.status,
              message: myJoinRequest.message,
              createdAt: myJoinRequest.createdAt,
            }
          : null,
      }
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))

  res.json({
    mine,
    invited,
    joined,
    open,
    incomingRequests,
    seatCount: Number(db.seatCount) || 20,
  })
})

app.post('/api/projects', requireUser, (req, res) => {
  const db = loadDb()
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 80) : ''
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 800) : ''
  const neededSkills = Array.isArray(req.body?.neededSkills)
    ? req.body.neededSkills
        .map((s) => String(s).trim())
        .filter(Boolean)
        .slice(0, 8)
    : []

  if (title.length < 3) return res.status(400).json({ error: 'عنوان پروژه کوتاه است' })
  if (description.length < 10) {
    return res.status(400).json({ error: 'توضیح پروژه حداقل ۱۰ کاراکتر باشد' })
  }

  const project = {
    id: randomUUID(),
    ownerId: req.user.id,
    ownerName: req.user.name,
    ownerContact: req.user.contact,
    title,
    description,
    neededSkills,
    invites: [],
    joinRequests: [],
    members: [
      {
        userId: req.user.id,
        name: req.user.name,
        role: 'owner',
        joinedAt: new Date().toISOString(),
      },
    ],
    status: 'open',
    approved: false,
    createdAt: new Date().toISOString(),
  }

  if (!Array.isArray(db.projects)) db.projects = []
  db.projects.unshift(project)
  saveDb(db)
  res.status(201).json({ project: withMemberContacts(db, project, req.user.id) })
})

app.post('/api/projects/:id/invite', requireUser, async (req, res) => {
  const db = loadDb()
  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  if (project.ownerId !== req.user.id) {
    return res.status(403).json({ error: 'فقط صاحب پروژه می‌تواند دعوت کند' })
  }
  if (project.approved === false) {
    return res.status(400).json({ error: 'پروژه هنوز توسط ادمین تایید نشده' })
  }
  if (project.status !== 'open') {
    return res.status(400).json({ error: 'این پروژه باز نیست' })
  }

  const toProfileId = typeof req.body?.toProfileId === 'string' ? req.body.toProfileId : ''
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 400) : ''
  const meeting = parseMeetAt(req.body)
  if (meeting.error) return res.status(400).json({ error: meeting.error })

  const target = (db.profiles || []).find((p) => p.id === toProfileId)
  if (!target) return res.status(404).json({ error: 'پروفایل پیدا نشد' })
  if (!target.userId) return res.status(400).json({ error: 'این پروفایل اکانت ندارد' })
  if (blockBetween(db, req.user.id, target.userId)) return res.status(403).json({ error: 'این کاربر در دسترس نیست', code: 'BLOCKED' })
  if (target.userId === req.user.id) {
    return res.status(400).json({ error: 'نمی‌توانی خودت را دعوت کنی' })
  }

  const alreadyMember = (project.members || []).some((m) => m.userId === target.userId)
  if (alreadyMember) return res.status(400).json({ error: 'این فرد عضو پروژه است' })

  const pending = (project.invites || []).some(
    (i) => i.toUserId === target.userId && i.status === 'pending',
  )
  if (pending) return res.status(400).json({ error: 'دعوت قبلی هنوز در انتظار است' })

  const invite = {
    id: randomUUID(),
    toUserId: target.userId,
    toProfileId: target.id,
    toName: target.name,
    toSkillName: target.skillName || null,
    message: message || `دعوت به همکاری در پروژه «${project.title}»`,
    meetAt: meeting.meetAt,
    status: 'pending',
    approved: true,
    createdAt: new Date().toISOString(),
  }

  const reservation = createReservation(db, {
    projectId: project.id,
    inviteId: invite.id,
    meetAt: meeting.meetAt,
    forUserId: target.userId,
    byUserId: req.user.id,
    status: 'held',
  })
  invite.reservationId = reservation.id

  if (!Array.isArray(project.invites)) project.invites = []
  project.invites.unshift(invite)

  pushChatMessage(db, req.user.id, target.userId, {
    type: 'card',
    card: {
      kind: 'project_invite',
      refId: invite.id,
      projectId: project.id,
      title: `دعوت به پروژه «${project.title}»`,
      message: invite.message,
      meetAt: invite.meetAt || null,
      status: invite.status,
    },
  })

  if (!(await stored(res, db))) return
  notifyMember(userById(db, target.userId), 'projectInvite', { fromName: req.user.name, projectTitle: project.title })
  res.status(201).json({ invite, project: withMemberContacts(db, project, req.user.id) })
})

app.patch('/api/projects/:id/invites/:inviteId', requireUser, (req, res) => {
  const db = loadDb()
  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })

  const invite = (project.invites || []).find((i) => i.id === req.params.inviteId)
  if (!invite) return res.status(404).json({ error: 'دعوت پیدا نشد' })
  if (invite.toUserId !== req.user.id) {
    return res.status(403).json({ error: 'دسترسی غیرمجاز' })
  }
  if (invite.status !== 'pending') {
    return res.status(400).json({ error: 'این دعوت قبلاً پاسخ داده شده' })
  }
  if (invite.approved === false) {
    return res.status(400).json({ error: 'این دعوت هنوز توسط ادمین تایید نشده' })
  }

  const status = req.body?.status
  if (!['accepted', 'declined'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' })
  }

  invite.status = status
  invite.updatedAt = new Date().toISOString()
  updateCardStatus(db, 'project_invite', invite.id, status)

  if (invite.reservationId) {
    updateReservationStatus(
      db,
      invite.reservationId,
      status === 'accepted' ? 'confirmed' : 'cancelled',
    )
  }

  if (status === 'accepted') {
    if (!Array.isArray(project.members)) project.members = []
    if (!project.members.some((m) => m.userId === req.user.id)) {
      project.members.push({
        userId: req.user.id,
        name: req.user.name,
        contact: req.user.contact || '',
        role: 'member',
        joinedAt: new Date().toISOString(),
      })
    }
  }

  saveDb(db)
  res.json({ invite, project: withMemberContacts(db, project, req.user.id) })
})

app.post('/api/projects/:id/join-request', requireUser, (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.user.id)
  if (!user) return res.status(401).json({ error: 'وارد نشده‌اید' })
  if (!user.contact) {
    return res.status(403).json({ error: 'اول پروفایلت را تکمیل کن' })
  }

  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  if (project.ownerId === user.id) {
    return res.status(400).json({ error: 'نمی‌توانی به پروژه خودت درخواست بدهی' })
  }
  if (blockBetween(db, user.id, project.ownerId)) return res.status(403).json({ error: 'این پروژه در دسترس نیست', code: 'BLOCKED' })
  if (project.approved === false) {
    return res.status(400).json({ error: 'این پروژه هنوز تایید نشده' })
  }
  if (project.status !== 'open') {
    return res.status(400).json({ error: 'این پروژه باز نیست' })
  }
  if ((project.members || []).some((m) => m.userId === user.id)) {
    return res.status(400).json({ error: 'قبلاً عضو این پروژه هستی' })
  }

  if (!Array.isArray(project.joinRequests)) project.joinRequests = []
  const existing = project.joinRequests.find(
    (r) => r.fromUserId === user.id && r.status !== 'declined',
  )
  if (existing) {
    return res.status(400).json({ error: 'قبلاً درخواست همکاری فرستاده‌ای' })
  }

  const message =
    typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 400) : ''
  if (message.length < 5) {
    return res.status(400).json({ error: 'متن درخواست حداقل ۵ کاراکتر باشد' })
  }

  const profile = findUserProfile(db, user.id)
  const joinRequest = {
    id: randomUUID(),
    fromUserId: user.id,
    fromName: user.name,
    fromContact: user.contact || '',
    fromSkillName: profile?.skillName || user.skillName || null,
    fromProfileId: profile?.id || null,
    message,
    status: 'pending',
    createdAt: new Date().toISOString(),
  }

  project.joinRequests.unshift(joinRequest)

  pushChatMessage(db, user.id, project.ownerId, {
    type: 'card',
    card: {
      kind: 'join_request',
      refId: joinRequest.id,
      projectId: project.id,
      title: `درخواست همکاری در «${project.title}»`,
      message: joinRequest.message,
      status: joinRequest.status,
    },
  })

  saveDb(db)
  res.status(201).json({
    joinRequest: {
      id: joinRequest.id,
      status: joinRequest.status,
      message: joinRequest.message,
      createdAt: joinRequest.createdAt,
    },
    projectId: project.id,
  })
})

app.patch('/api/projects/:id/join-requests/:requestId', requireUser, (req, res) => {
  const db = loadDb()
  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  if (project.ownerId !== req.user.id) {
    return res.status(403).json({ error: 'فقط صاحب پروژه می‌تواند پاسخ دهد' })
  }

  if (!Array.isArray(project.joinRequests)) project.joinRequests = []
  const joinRequest = project.joinRequests.find((r) => r.id === req.params.requestId)
  if (!joinRequest) return res.status(404).json({ error: 'درخواست پیدا نشد' })
  if (joinRequest.status !== 'pending') {
    return res.status(400).json({ error: 'این درخواست قبلاً پاسخ داده شده' })
  }

  const status = req.body?.status
  if (!['accepted', 'declined'].includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' })
  }

  joinRequest.status = status
  joinRequest.updatedAt = new Date().toISOString()
  updateCardStatus(db, 'join_request', joinRequest.id, status)

  if (joinRequest.reservationId) {
    updateReservationStatus(
      db,
      joinRequest.reservationId,
      status === 'accepted' ? 'confirmed' : 'cancelled',
    )
  }

  if (status === 'accepted') {
    if (!Array.isArray(project.members)) project.members = []
    if (!project.members.some((m) => m.userId === joinRequest.fromUserId)) {
      project.members.push({
        userId: joinRequest.fromUserId,
        name: joinRequest.fromName,
        contact: joinRequest.fromContact || '',
        role: 'member',
        joinedAt: new Date().toISOString(),
      })
    }
  }

  saveDb(db)
  if (status === 'accepted') {
    notifyMember(userById(db, joinRequest.fromUserId), 'joinAccepted', { projectTitle: project.title })
  }
  res.json({ joinRequest: { ...joinRequest, fromName: '', fromContact: '' }, project: withMemberContacts(db, project, req.user.id) })
})

// --- Campaigns ("تبلیغات"): the staff's list of promotions. Each has a code a customer can type at checkout,
// a discount (a percentage of the order or a fixed amount), and optionally a cap on how many orders may use it.
const CAMPAIGN_CODE = /^[A-Z0-9_-]{3,20}$/
const MAX_CAMPAIGN_AMOUNT = 100_000_000

/** Codes are compared without regard to case or surrounding spaces. */
function normalizeCode(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : ''
}

/** Orders that used a campaign and were not cancelled: what its cap counts. */
function campaignUses(db, campaignId, exceptOrderId = null) {
  return (db.orders || []).filter(
    (o) => o.campaignId === campaignId && o.status !== 'cancelled' && o.id !== exceptOrderId,
  ).length
}

/** The discount of one campaign on an order of `subtotal`; never more than the order itself. */
function discountFor(campaign, subtotal) {
  const amount =
    campaign.type === 'percent' ? Math.round((subtotal * campaign.value) / 100) : campaign.value
  return Math.max(0, Math.min(subtotal, amount))
}

/**
 * The campaign a customer's code belongs to, or why it cannot be used. `exceptOrderId`: an order being changed,
 * whose own use of the code does not count against its cap.
 */
function findUsableCampaign(db, rawCode, exceptOrderId = null) {
  const code = normalizeCode(rawCode)
  const campaign = (db.campaigns || []).find((c) => c.code === code)
  if (!campaign) return { error: 'کد تخفیف معتبر نیست' }
  if (campaign.maxUses != null && campaignUses(db, campaign.id, exceptOrderId) >= campaign.maxUses) {
    return { error: 'ظرفیت این کد تخفیف تمام شده است' }
  }
  return { campaign }
}

/** A campaign as the staff see it, with how many orders have used it. */
function campaignForStaff(db, campaign, req) {
  const orders = departmentOrders(db.orders, req.department).filter(o => req.window.includes(o.createdAt))
  return { ...campaign, usedCount: campaignUses({ orders }, campaign.id) }
}

/** A campaign's fields from a staff form, checked; or the reason they are not acceptable. */
function readCampaignInput(db, body, existing = null) {
  const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 60) : ''
  if (title.length < 2) return { error: 'عنوان تبلیغ را وارد کنید' }
  const code = normalizeCode(body?.code)
  if (!CAMPAIGN_CODE.test(code)) {
    return { error: 'کد تخفیف باید ۳ تا ۲۰ حرف انگلیسی، عدد، خط تیره یا زیرخط باشد' }
  }
  if ((db.campaigns || []).some((c) => c.code === code && c.id !== existing?.id)) {
    return { error: 'این کد تخفیف قبلاً ساخته شده است' }
  }
  const type = body?.type === 'amount' ? 'amount' : body?.type === 'percent' ? 'percent' : null
  if (!type) return { error: 'نوع تخفیف را انتخاب کنید' }
  const value = Number(body?.value)
  if (!Number.isInteger(value) || value < 1) return { error: 'مقدار تخفیف معتبر نیست' }
  if (type === 'percent' && value > 100) return { error: 'درصد تخفیف باید بین ۱ تا ۱۰۰ باشد' }
  if (type === 'amount' && value > MAX_CAMPAIGN_AMOUNT) return { error: 'مبلغ تخفیف بیش از حد مجاز است' }
  // No cap means the code works for any number of orders.
  const rawMax = body?.maxUses
  const maxUses = rawMax === null || rawMax === undefined || rawMax === '' ? null : Number(rawMax)
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
    return { error: 'سقف تعداد استفاده باید یک عدد مثبت باشد' }
  }
  return { fields: { title, code, type, value, maxUses } }
}

function accessForStaff(db, req) {
  const settings = settingsOf(db)
  const members = (db.users || [])
    .filter((u) => u.contact && !u.testUser)
    .map((u) => ({
      id: u.id,
      name: u.name,
      contact: u.contact,
      clubUntil: u.clubUntil || null,
      // Always subscribed by rule, whatever the date says.
      always: alwaysSubscribed(u),
      active: subscriptionActive(u),
    }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'fa'))
  // The address this very request came from, so the staff can add the cafe's own without looking it up.
  return { ...settings, members, yourIp: requestIp(req) }
}

app.get('/api/admin/access', requireAdmin, (req, res) => {
  res.json(accessForStaff(loadDb(), req))
})

app.patch('/api/admin/access', requireAdmin, async (req, res) => {
  const db = loadDb()
  const settings = settingsOf(db)
  if (typeof req.body?.clubSubscription === 'boolean') settings.flags.clubSubscription = req.body.clubSubscription
  if (typeof req.body?.christmasTheme === 'boolean') settings.flags.christmasTheme = req.body.christmasTheme
  if (typeof req.body?.skillsProjects === 'boolean') settings.flags.skillsProjects = req.body.skillsProjects
  if (Array.isArray(req.body?.ipWhitelist)) {
    const entries = [...new Set(req.body.ipWhitelist.map((e) => String(e).trim()).filter(Boolean))]
    if (entries.length > MAX_ALLOWED_ADDRESSES) return res.status(400).json({ error: 'تعداد نشانی‌ها زیاد است' })
    const bad = entries.find((entry) => {
      const [base, bits] = entry.split('/')
      const range = bits === undefined || (/^\d{1,2}$/.test(bits) && Number(bits) <= 32 && net.isIPv4(base))
      return !net.isIP(base) || !range
    })
    if (bad) return res.status(400).json({ error: `نشانی «${bad}» معتبر نیست` })
    settings.ipWhitelist = entries
  }
  // Only the access part is rebuilt here; anything else kept in settings (the menu's order) stays.
  db.settings = { ...(db.settings || {}), ...settings }
  if (!(await stored(res, db))) return
  res.json(accessForStaff(db, req))
})

// One month of planB club for a member, added to whatever they still have.
app.post('/api/admin/users/:id/club', requireAdmin, async (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.params.id)
  if (!user) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const from = Math.max(Date.now(), user.clubUntil ? new Date(user.clubUntil).getTime() : 0)
  user.clubUntil = new Date(from + CLUB_SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  if (!(await stored(res, db))) return
  res.json(accessForStaff(db, req))
})

app.delete('/api/admin/users/:id/club', requireAdmin, async (req, res) => {
  const db = loadDb()
  const user = (db.users || []).find((u) => u.id === req.params.id)
  if (!user) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  delete user.clubUntil
  if (!(await stored(res, db))) return
  res.json(accessForStaff(db, req))
})

app.get('/api/admin/campaigns', requireAdmin, (req, res) => {
  const db = loadDb()
  const campaigns = (db.campaigns || [])
    .map((c) => campaignForStaff(db, c, req))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const page = requestedPage(req, campaigns)
  res.json({ campaigns: page ? page.items : campaigns, hasMore: page ? page.hasMore : false })
})

app.post('/api/admin/campaigns', requireAdmin, async (req, res) => {
  const db = loadDb()
  const input = readCampaignInput(db, req.body)
  if (input.error) return res.status(400).json({ error: input.error })
  const now = new Date().toISOString()
  const campaign = { id: randomUUID(), ...input.fields, createdAt: now, updatedAt: now }
  if (!Array.isArray(db.campaigns)) db.campaigns = []
  db.campaigns.unshift(campaign)
  if (!(await stored(res, db))) return
  res.status(201).json({ campaign: campaignForStaff(db, campaign, req) })
})

app.patch('/api/admin/campaigns/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const campaign = (db.campaigns || []).find((c) => c.id === req.params.id)
  if (!campaign) return res.status(404).json({ error: 'تبلیغ پیدا نشد' })
  const input = readCampaignInput(db, req.body, campaign)
  if (input.error) return res.status(400).json({ error: input.error })
  Object.assign(campaign, input.fields, { updatedAt: new Date().toISOString() })
  if (!(await stored(res, db))) return
  res.json({ campaign: campaignForStaff(db, campaign, req) })
})

// —— The menu, edited by the staff ——
// New products use unique IDs so a deleted item's history and pairings cannot transfer to its replacement.
const MENU_NAME_MAX = 60
const MENU_CATEGORY_MAX = 30
const MENU_DESC_MAX = 120
const MENU_PRICE_MAX = 100_000_000

/** The item's fields from a staff form, checked; or the reason they cannot be used. */
function readMenuItemInput(body) {
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const category = text(body?.category, MENU_CATEGORY_MAX)
  const name = text(body?.name, MENU_NAME_MAX)
  const desc = text(body?.desc, MENU_DESC_MAX)
  const price = Number(body?.price)
  if (!category) return { error: 'دسته را انتخاب یا وارد کنید' }
  if (!name) return { error: 'نام آیتم را وارد کنید' }
  if (!Number.isInteger(price) || price <= 0 || price > MENU_PRICE_MAX) {
    return { error: 'قیمت باید عددی درست و بزرگ‌تر از صفر (به تومان) باشد' }
  }
  return { fields: { category, name, price, desc } }
}

/**
 * The menu's order: the categories in the staff's order, and each category's items in theirs. The table reads
 * the menu back by id, so the order is kept apart, in settings (`menuOrder`, the item ids in order), and put
 * back when the server starts. Items it does not name yet keep their place after the ones it does.
 */
function applyMenuOrder(db) {
  const order = Array.isArray(db.settings?.menuOrder) ? db.settings.menuOrder : []
  const at = new Map(order.map((id, i) => [id, i]))
  const rank = (m, i) => at.get(m.id) ?? order.length + i
  db.menu = db.menu
    .map((m, i) => ({ m, r: rank(m, i) }))
    .sort((a, b) => a.r - b.r)
    .map(({ m }) => m)
  groupMenu(db)
}

/** Each category's items together, the categories in the order they first appear. */
function groupMenu(db) {
  const groups = new Map()
  for (const item of db.menu) {
    const key = `${departmentOf(item)}:${item.category}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  db.menu = [...groups.values()].flat()
}

/** After any change to the menu: grouped again, and its order kept for the next start. */
function rememberMenuOrder(db) {
  groupMenu(db)
  db.settings = { ...(db.settings || {}), menuOrder: db.menu.map((m) => m.id) }
}

app.post('/api/admin/menu', requireAdmin, async (req, res) => {
  const db = loadDb()
  const input = readMenuItemInput(req.body)
  if (input.error) return res.status(400).json({ error: input.error })
  const item = { id: randomUUID(), ...input.fields, department: req.department ?? 'bar' }
  // At the end of its category (or as a new category at the end of the menu).
  db.menu.push(item)
  rememberMenuOrder(db)
  if (!(await stored(res, db))) return
  res.status(201).json({ item: { ...item, photo: menuPhotoId(item) } })
})

app.patch('/api/admin/menu/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const item = db.menu.find((m) => m.id === req.params.id && inDepartment(m, req.department))
  if (!item) return res.status(404).json({ error: 'آیتم پیدا نشد' })
  const input = readMenuItemInput(req.body)
  if (input.error) return res.status(400).json({ error: input.error })
  Object.assign(item, input.fields)
  // Moved to another category, it goes to the end of that one.
  rememberMenuOrder(db)
  if (!(await stored(res, db))) return
  res.json({ item: { ...item, photo: menuPhotoId(item) } })
})

// A menu item's photo: the body is the picture itself (a square JPEG from the panel's cropper). It replaces any
// earlier one, whose file is deleted.
app.put(
  '/api/admin/menu/:id/photo',
  requireAdmin,
  express.raw({ type: () => true, limit: MENU_PHOTO_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const item = db.menu.find((m) => m.id === req.params.id && inDepartment(m, req.department))
    if (!item) return res.status(404).json({ error: 'آیتم پیدا نشد' })
    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffMedia(body)
    if (!mime || !mime.startsWith('image/')) return res.status(400).json({ error: 'فقط عکس (JPEG، PNG، WebP) می‌شود گذاشت' })
    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing a menu photo failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره عکس ممکن نشد' })
    }
    const previous = item.photo?.id
    item.photo = { id, mime, size: body.length, updatedAt: new Date().toISOString() }
    if (!(await stored(res, db))) return
    if (previous) dropUnnamedMedia(db, [previous])
    res.json({ item: { ...item, photo: id } })
  },
)

// Removing a menu item's photo: the menu shows the item without one.
app.delete('/api/admin/menu/:id/photo', requireAdmin, async (req, res) => {
  const db = loadDb()
  const item = db.menu.find((m) => m.id === req.params.id && inDepartment(m, req.department))
  if (!item) return res.status(404).json({ error: 'آیتم پیدا نشد' })
  const previous = item.photo?.id
  delete item.photo
  if (!(await stored(res, db))) return
  if (previous) dropUnnamedMedia(db, [previous])
  res.json({ item: { ...item, photo: null } })
})

// Orders already placed keep the name and price they were placed with; a cart still holding the item simply
// leaves it out when ordered. The last item cannot go: an empty menu is refilled with the default one.
app.delete('/api/admin/menu/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const item = db.menu.find((m) => m.id === req.params.id && inDepartment(m, req.department))
  if (!item) return res.status(404).json({ error: 'آیتم پیدا نشد' })
  if (db.menu.length === 1) return res.status(400).json({ error: 'منو نمی‌تواند خالی بماند؛ اول آیتم دیگری اضافه کنید' })
  const photo = item.photo?.id
  db.menu = db.menu.filter((m) => m.id !== req.params.id)
  // Its recipe goes with it; the store's ingredients stay.
  db.recipes = (db.recipes || []).filter((r) => r.id !== req.params.id)
  rememberMenuOrder(db)
  if (!(await stored(res, db))) return
  if (photo) dropUnnamedMedia(db, [photo])
  res.json({ ok: true })
})

// A new order for the whole menu: every item's id, once each, in the order wanted. Categories take the order of
// their first item. A list that does not match the menu (someone else changed it meanwhile) is refused.
app.put('/api/admin/menu/order', requireAdmin, async (req, res) => {
  const db = loadDb()
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : []
  const byId = new Map(db.menu.filter((item) => inDepartment(item, req.department)).map((m) => [m.id, m]))
  if (ids.length !== byId.size || new Set(ids).size !== ids.length || !ids.every((id) => byId.has(id))) {
    return res.status(409).json({ error: 'منو در این فاصله تغییر کرده؛ صفحه را دوباره باز کنید' })
  }
  let position = 0
  db.menu = db.menu.map((item) => byId.has(item.id) ? byId.get(ids[position++]) : item)
  rememberMenuOrder(db)
  if (!(await stored(res, db))) return
  res.json({ menu: db.menu.filter((item) => inDepartment(item, req.department)).map((m) => ({ ...m, photo: menuPhotoId(m) })) })
})

// —— Email texts, edited by the staff ——
// Each email's subject and text can be replaced; an empty field goes back to the original. A test email shows
// how it reads, with sample names.
const EMAIL_SUBJECT_MAX = 150
const EMAIL_TEXT_MAX = 2000
/** Two Persian text messages' worth: a longer one costs more. */
const SMS_TEXT_MAX = 140

function emailTemplatesForStaff() {
  return Object.keys(DEFAULT_TEMPLATES).map((kind) => ({
    kind,
    ...TEMPLATE_INFO[kind],
    ...templateFor(kind),
    sms: smsTextFor(kind),
    original: { ...DEFAULT_TEMPLATES[kind], sms: DEFAULT_SMS_TEXTS[kind] },
  }))
}

/** Whether each way of telling members is set up, for the admin page. */
const channelsForStaff = () => ({ enabled: mailEnabled(), smsEnabled: smsEnabled() })

app.get('/api/admin/email-templates', requireAdmin, (_req, res) => {
  res.json({ templates: emailTemplatesForStaff(), ...channelsForStaff() })
})

app.put('/api/admin/email-templates/:kind', requireAdmin, (req, res) => {
  const { kind } = req.params
  if (!DEFAULT_TEMPLATES[kind]) return res.status(404).json({ error: 'این ایمیل وجود ندارد' })
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, EMAIL_SUBJECT_MAX) : ''
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, EMAIL_TEXT_MAX) : ''
  const db = loadDb()
  const own = { ...(db.settings?.emailTemplates || {}) }
  // The same as the original is kept as "no own text", so the original keeps applying.
  const keep = (value, original) => (value && value !== original ? value : undefined)
  const next = { subject: keep(subject, DEFAULT_TEMPLATES[kind].subject), text: keep(text, DEFAULT_TEMPLATES[kind].text) }
  if (next.subject || next.text) own[kind] = next
  else delete own[kind]
  // The text message, the same way: empty or the original means the original.
  const sms = typeof req.body?.sms === 'string' ? req.body.sms.trim().slice(0, SMS_TEXT_MAX) : ''
  const ownSms = { ...(db.settings?.smsTemplates || {}) }
  if (sms && sms !== DEFAULT_SMS_TEXTS[kind]) ownSms[kind] = sms
  else delete ownSms[kind]
  db.settings = { ...(db.settings || {}), emailTemplates: own, smsTemplates: ownSms }
  saveDb(db)
  res.json({ templates: emailTemplatesForStaff(), ...channelsForStaff() })
})

app.post('/api/admin/email-templates/:kind/test', requireAdmin, async (req, res) => {
  try {
    await sendTestEmail(req.params.kind, req.body?.to)
    res.json({ ok: true })
  } catch (error) {
    res.status(400).json({ error: error.message || 'فرستادن ایمیل آزمایشی ناموفق بود' })
  }
})

// Deleting a campaign ends its code. Orders that already used it keep the discount they were given.
app.delete('/api/admin/campaigns/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const before = (db.campaigns || []).length
  db.campaigns = (db.campaigns || []).filter((c) => c.id !== req.params.id)
  if (db.campaigns.length === before) return res.status(404).json({ error: 'تبلیغ پیدا نشد' })
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// What a code would take off, before the order is placed: the cart sheet shows it under the total.
// `orderId`: the customer is changing that order, and its own use of the code does not count against the cap.
app.post('/api/discounts/check', (req, res) => {
  const db = loadDb()
  const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId : null
  const found = findUsableCampaign(db, req.body?.code, orderId)
  if (found.error) return res.status(400).json({ error: found.error })
  const picked = orderLines(db, req.body?.items)
  if (picked.error) return res.status(400).json({ error: picked.error })
  const { campaign } = found
  res.json({
    discount: {
      code: campaign.code,
      title: campaign.title,
      type: campaign.type,
      value: campaign.value,
      amount: discountFor(campaign, picked.subtotal),
    },
  })
})

/** How many guest orders one device may ask about at once. */
const GUEST_ORDER_LOOKUP_LIMIT = 30

/** The lines and total of an order from what the customer picked, priced from the menu; or the reason not. */
function orderLines(db, items) {
  if (!Array.isArray(items) || items.length === 0) return { error: 'سبد خرید خالی است' }
  const menuMap = Object.fromEntries(db.menu.map((m) => [m.id, m]))
  // The same item twice in what was sent counts as one line.
  const qtyById = new Map()
  for (const item of items) {
    if (!menuMap[item?.id]) continue
    qtyById.set(item.id, (qtyById.get(item.id) || 0) + Math.max(1, Math.floor(Number(item.qty) || 1)))
  }
  const lines = []
  let subtotal = 0
  for (const [id, qty] of qtyById) {
    const product = menuMap[id]
    // At most MAX_PER_ITEM of one item in an order (product owner, 2026-11-22).
    if (qty > MAX_PER_ITEM) {
      return { error: `از «${product.name}» حداکثر ${MAX_PER_ITEM.toLocaleString('fa-IR')} عدد در هر سفارش` }
    }
    lines.push({ id, name: product.name, price: product.price, qty, lineTotal: product.price * qty, department: departmentOf(product) })
    subtotal += product.price * qty
  }
  if (lines.length === 0) return { error: 'آیتم معتبری انتخاب نشده' }
  return { lines, subtotal }
}

const GUEST_NAME_MIN = 2
const GUEST_NAME_MAX = 40

/** A guest's name for their order: one line, inner runs of spaces as one, at most GUEST_NAME_MAX characters. */
function orderName(raw) {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, GUEST_NAME_MAX) : ''
}

/**
 * A discount the staff give an order (product owner, 2026-11-24): `{ type: 'percent' | 'amount', value }`, a
 * whole percentage from 1 to 100 or a whole toman amount, like a campaign's terms. Returns it, or why not.
 */
function staffDiscountInput(raw) {
  const type = raw?.type
  const value = Number(raw?.value)
  if (type !== 'percent' && type !== 'amount') return { error: 'نوع تخفیف را انتخاب کنید' }
  if (!Number.isInteger(value) || value < 1) return { error: 'مقدار تخفیف معتبر نیست' }
  if (type === 'percent' && value > 100) return { error: 'درصد تخفیف حداکثر ۱۰۰ است' }
  if (type === 'amount' && value > MAX_CAMPAIGN_AMOUNT) return { error: 'مبلغ تخفیف بیش از حد است' }
  return { discount: { type, value } }
}

/** An order's price from its items and the discount terms it carries (a campaign's or the staff's). */
function priceOrder(order) {
  order.subtotal = order.items.reduce((sum, line) => sum + line.lineTotal, 0)
  if (order.discountType) {
    order.discountAmount = discountFor({ type: order.discountType, value: order.discountValue }, order.subtotal)
  } else {
    delete order.discountAmount
  }
  order.total = order.subtotal - (order.discountAmount || 0)
}

/** Every field a discount puts on an order (a campaign's or the staff's); priceOrder then drops its amount. */
const DISCOUNT_FIELDS = ['campaignId', 'campaignTitle', 'discountCode', 'discountType', 'discountValue', 'discountBy']

function clearDiscount(order) {
  for (const field of DISCOUNT_FIELDS) delete order[field]
}

/**
 * A campaign's terms copied onto an order, so its price stays right if the campaign is later changed or deleted,
 * and can be worked out again when the order changes.
 */
function campaignTerms(campaign) {
  return {
    campaignId: campaign.id,
    campaignTitle: campaign.title,
    discountCode: campaign.code,
    discountType: campaign.type,
    discountValue: campaign.value,
  }
}

mountRecommendations(app, { loadDb, stored, orderLines, findUsableCampaign, discountFor })

app.post('/api/orders', async (req, res) => {
  const { seat, items, note } = req.body || {}
  const db = loadDb()
  const hasSeat = seat !== null && seat !== undefined && seat !== '' && Number(seat) !== 0
  const seatNum = hasSeat ? Number(seat) : null

  if (hasSeat && (!seatNum || seatNum < 1 || seatNum > db.seatCount)) {
    return res.status(400).json({ error: 'شماره صندلی معتبر نیست' })
  }
  const picked = orderLines(db, items)
  if (picked.error) return res.status(400).json({ error: picked.error })
  const { lines: normalized, subtotal } = picked

  // A signed-in member's order is theirs: it is kept on their account and, when they have one, on their skill
  // profile, so it shows in their own order history. Anyone else orders without an account and gives their name
  // (product owner, 2026-11-24), which is what the staff see on the order.
  const member = findUserByToken(db, req.headers['x-user-token'])
  const profile = member ? findUserProfile(db, member.id) : null
  const guestName = member ? '' : orderName(req.body?.guestName)
  if (!member && guestName.length < GUEST_NAME_MIN) {
    return res.status(400).json({ error: 'اسمت را بنویس تا سفارش با اسم تو ثبت شود', code: 'NAME_REQUIRED' })
  }

  // A discount code is optional, for members and guests alike. A code that cannot be used stops the order with
  // the reason, rather than quietly charging the full price.
  let campaign = null
  if (normalizeCode(req.body?.discountCode)) {
    const found = findUsableCampaign(db, req.body.discountCode)
    if (found.error) return res.status(400).json({ error: found.error })
    campaign = found.campaign
  }
  const discountAmount = campaign ? discountFor(campaign, subtotal) : 0

  const order = {
    id: randomUUID(),
    seat: seatNum,
    items: normalized,
    note: typeof note === 'string' ? note.slice(0, 200) : '',
    paymentType: 'unpaid',
    subtotal,
    total: subtotal - discountAmount,
    ...(campaign ? { ...campaignTerms(campaign), discountAmount } : {}),
    userId: member?.id || null,
    profileId: profile?.id || null,
    skillName: profile?.skillName || null,
    ...(guestName ? { guestName } : {}),
    status: 'new',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  // A guest has no account to find the order by later, so their device gets a secret for it: with it they can
  // see the order's status and change the order until the staff accept it. A member's order needs none.
  if (!member) order.guestToken = makeToken()

  // Checked here, in the same step that adds the order (no waiting in between), so two orders cannot both take
  // the last serving: this one holds its ingredients from now until it is served or cancelled.
  const short = stockProblem(db, normalized)
  if (short) return res.status(409).json({ error: short, code: 'OUT_OF_STOCK' })
  recordPairing(db, order, req.body.recommendationToken)
  db.orders.unshift(order)
  if (!(await stored(res, db))) return
  // The staff's panel hears and sees a new online order at once (order alerts in the admin panel).
  announceNewOrder(db, order)
  console.log('[ORDER-ALERT] new order', order.id, 'seat', order.seat, 'total', order.total, 'customer', customerNameOf(db, order))
  res.status(201).json({ order: publicOrder(order), guestToken: order.guestToken || null })
})

function announceNewOrder(db, order, submittedBy) {
  notifyStaff((staff) => {
    if (staff.id === submittedBy || staff.active === false) return null
    const ticket = departmentOrder(order, staffDepartment(staff))
    if (!ticket) return null
    return {
      type: 'order-new',
      order: {
        id: order.id,
        seat: order.seat,
        total: ticket.total,
        departments: orderDepartments(ticket),
        customerName: customerNameOf(db, order),
        createdAt: order.createdAt,
      },
    }
  }, 'orders.view')
}

// The orders a guest's device placed, newest first: it sends the secrets it was given, and gets those orders
// with their current status. `editable` is true until the staff accept the order.
app.post('/api/guest/orders', (req, res) => {
  const tokens = Array.isArray(req.body?.tokens)
    ? req.body.tokens.filter((t) => typeof t === 'string' && t.length >= 20).slice(0, GUEST_ORDER_LOOKUP_LIMIT)
    : []
  const wanted = new Set(tokens)
  const orders = (loadDb().orders || [])
    .filter((o) => o.guestToken && wanted.has(o.guestToken))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((o) => ({ ...publicOrder(o), editable: o.status === 'new' }))
  res.json({ orders })
})

/**
 * Changes what an order holds (its items and note) for the person who placed it. Allowed only while the order
 * is still waiting for the staff; returns the reason otherwise.
 */
function editOwnOrder(db, order, body) {
  if (order.status !== 'new') {
    return { status: 409, error: 'این سفارش تأیید شده و دیگر قابل ویرایش نیست' }
  }
  const picked = orderLines(db, body?.items)
  if (picked.error) return { status: 400, error: picked.error }
  // What this order already holds counts as its own: only what the change adds must be in stock.
  const short = stockProblem(db, picked.lines, order.id)
  if (short) return { status: 409, error: short }

  // The discount code may be changed too (product owner, 2026-11-24): `discountCode` left out keeps the order's
  // discount, an empty one removes its code, another code takes the old one's place (checked as at checkout, the
  // order's own use not counted against the cap). A discount the staff gave is theirs to change, not the customer's.
  let campaign
  const codeSent = body?.discountCode !== undefined && body?.discountCode !== null
  const code = codeSent ? normalizeCode(body.discountCode) : ''
  if (codeSent && order.discountBy === 'staff') {
    return { status: 409, error: 'روی این سفارش تخفیف کافه هست؛ کد تخفیف دیگری نمی‌شود زد' }
  }
  if (code && code !== order.discountCode) {
    const found = findUsableCampaign(db, code, order.id)
    if (found.error) return { status: 400, error: found.error }
    campaign = found.campaign
  }

  order.items = picked.lines
  if (codeSent && !code) clearDiscount(order)
  if (campaign) {
    clearDiscount(order)
    Object.assign(order, campaignTerms(campaign))
  }
  // Whatever discount the order now has (a code's, or the staff's), its amount follows the new contents.
  priceOrder(order)
  if (typeof body?.note === 'string') order.note = body.note.slice(0, 200)
  order.updatedAt = new Date().toISOString()
  // Shown to the staff, so a changed order is not mistaken for what they read a minute ago; the customer's doing.
  order.editedAt = order.updatedAt
  delete order.editedBy
  return {}
}

/**
 * The person who placed an order takes it back. Allowed only while it is still waiting for the staff. The order
 * is kept as cancelled, marked as the customer's doing, so the staff and the accounts still see what happened.
 */
function cancelOwnOrder(db, order) {
  if (order.status !== 'new') {
    return { status: 409, error: 'این سفارش تأیید شده و دیگر قابل حذف نیست' }
  }
  order.status = 'cancelled'
  order.cancelledBy = 'customer'
  order.updatedAt = new Date().toISOString()
  return {}
}

app.delete('/api/guest/orders/:id', async (req, res) => {
  const db = loadDb()
  const token = req.headers['x-order-token']
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  if (!order || !order.guestToken || typeof token !== 'string' || order.guestToken !== token) {
    return res.status(404).json({ error: 'سفارش پیدا نشد' })
  }
  const failed = cancelOwnOrder(db, order)
  if (failed.error) return res.status(failed.status).json({ error: failed.error })
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// A guest changes their own order while it is still waiting for the staff.
app.patch('/api/guest/orders/:id', async (req, res) => {
  const db = loadDb()
  const token = req.headers['x-order-token']
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  // An unknown order and a wrong secret look the same from outside.
  if (!order || !order.guestToken || typeof token !== 'string' || order.guestToken !== token) {
    return res.status(404).json({ error: 'سفارش پیدا نشد' })
  }
  const failed = editOwnOrder(db, order, req.body)
  if (failed.error) return res.status(failed.status).json({ error: failed.error })
  if (!(await stored(res, db))) return
  res.json({ order: { ...publicOrder(order), editable: true } })
})

app.get('/api/me/orders', requireUser, (req, res) => {
  const db = loadDb()
  const myId = req.user.id
  const myProfileIds = new Set(findUserProfiles(db, myId).map((p) => p.id))
  const orders = (db.orders || [])
    .filter(
      (o) =>
        o.userId === myId ||
        (o.profileId && myProfileIds.has(o.profileId)),
    )
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((o) => ({ ...publicOrder(o), editable: o.status === 'new' }))
  res.json({ orders })
})

// Orders a person placed as a guest become theirs when they sign in on the same device: the device sends the
// secrets it holds, and each of those orders that still belongs to nobody moves to this account (and to its
// skill profile, when there is one). From then on it is an ordinary member order, and the secret is dropped.
app.post('/api/me/orders/claim', requireUser, async (req, res) => {
  const db = loadDb()
  const tokens = Array.isArray(req.body?.tokens)
    ? req.body.tokens.filter((t) => typeof t === 'string' && t.length >= 20).slice(0, GUEST_ORDER_LOOKUP_LIMIT)
    : []
  const wanted = new Set(tokens)
  const profile = findUserProfile(db, req.user.id)
  let claimed = 0
  for (const order of db.orders || []) {
    if (!order.guestToken || !wanted.has(order.guestToken) || order.userId) continue
    order.userId = req.user.id
    order.profileId = profile?.id || null
    order.skillName = profile?.skillName || null
    delete order.guestToken
    claimed += 1
  }
  if (claimed && !(await stored(res, db))) return
  res.json({ claimed })
})

app.delete('/api/me/orders/:id', requireUser, async (req, res) => {
  const db = loadDb()
  const myProfileIds = new Set(findUserProfiles(db, req.user.id).map((p) => p.id))
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  const mine = order && (order.userId === req.user.id || (order.profileId && myProfileIds.has(order.profileId)))
  if (!mine) return res.status(404).json({ error: 'سفارش پیدا نشد' })
  const failed = cancelOwnOrder(db, order)
  if (failed.error) return res.status(failed.status).json({ error: failed.error })
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// A member changes their own order while it is still waiting for the staff.
app.patch('/api/me/orders/:id', requireUser, async (req, res) => {
  const db = loadDb()
  const myProfileIds = new Set(findUserProfiles(db, req.user.id).map((p) => p.id))
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  const mine = order && (order.userId === req.user.id || (order.profileId && myProfileIds.has(order.profileId)))
  if (!mine) return res.status(404).json({ error: 'سفارش پیدا نشد' })
  const failed = editOwnOrder(db, order, req.body)
  if (failed.error) return res.status(failed.status).json({ error: failed.error })
  if (!(await stored(res, db))) return
  res.json({ order: { ...publicOrder(order), editable: true } })
})

app.post('/api/me/orders/:id/review', requireUser, async (req, res) => {
  const db = loadDb()
  const myId = req.user.id
  const myProfileIds = new Set(findUserProfiles(db, myId).map((p) => p.id))
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  if (!order) return res.status(404).json({ error: 'سفارش پیدا نشد' })

  const owned =
    order.userId === myId || (order.profileId && myProfileIds.has(order.profileId))
  if (!owned) return res.status(403).json({ error: 'این سفارش مال تو نیست' })
  if (order.status !== 'done') return res.status(400).json({ error: 'بعد از تحویل سفارش می‌شود به آن امتیاز داد' })
  const failed = rateOrder(order, req.body)
  if (failed) return res.status(400).json({ error: failed })
  if (!(await stored(res, db))) return
  res.json({ order: publicOrder(order) })
})

/**
 * A customer's stars (1 to 5) and comment on their order, kept on the order for the staff's feedback list (product
 * owner, 2026-11-25). Returns why not, or null once it is set; sent again, it replaces the last.
 */
function rateOrder(order, body) {
  const rating = Number(body?.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'امتیاز باید بین ۱ تا ۵ باشد'
  order.rating = rating
  order.review = typeof body?.review === 'string' ? body.review.trim().slice(0, 500) : ''
  order.reviewedAt = new Date().toISOString()
  order.updatedAt = order.reviewedAt
  return null
}

// A guest rates their own order (product owner, 2026-11-25), with the secret their device was given for it, once it
// has been served: so the café hears from those who order without an account too.
app.post('/api/guest/orders/:id/review', async (req, res) => {
  const db = loadDb()
  const token = req.headers['x-order-token']
  const order = (db.orders || []).find((o) => o.id === req.params.id)
  if (!order || !order.guestToken || typeof token !== 'string' || order.guestToken !== token) {
    return res.status(404).json({ error: 'سفارش پیدا نشد' })
  }
  if (order.status !== 'done') return res.status(400).json({ error: 'بعد از تحویل سفارش می‌شود به آن امتیاز داد' })
  const failed = rateOrder(order, req.body)
  if (failed) return res.status(400).json({ error: failed })
  if (!(await stored(res, db))) return
  res.json({ order: publicOrder(order) })
})

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const db = loadDb()
  const visible = departmentOrders(db.orders, req.department).filter(req.window.order)
  const { orders: matches, counts } = filterOrders(db, visible, req.query, req.window.now)
  const page = requestedPage(req, matches)
  res.json({
    counts,
    orders: (page ? page.items : matches).map((o) => ({ ...staffOrderFor(o, req), customerName: customerNameOf(db, o) })),
    hasMore: page ? page.hasMore : false,
  })
})

// The staff place an order themselves (product owner, 2026-11-25): for someone ordering at the counter or by phone.
// The same checks as a customer's order (the menu, the stock); the customer's name is optional (the staff may leave
// it out), a seat too, and the staff may give it a discount as when they change an order. It is marked as placed
// by the café, by whom, and starts as new, like any other.
app.post('/api/admin/orders', requireAdmin, async (req, res) => {
  const db = loadDb()
  const body = req.body || {}
  const hasSeat = body.seat !== null && body.seat !== undefined && body.seat !== '' && Number(body.seat) !== 0
  const seatNum = hasSeat ? Number(body.seat) : null
  if (hasSeat && (!Number.isInteger(seatNum) || seatNum < 1 || seatNum > db.seatCount)) {
    return res.status(400).json({ error: 'شماره صندلی معتبر نیست' })
  }
  const picked = orderLines(db, body.items)
  if (picked.error) return res.status(400).json({ error: picked.error })
  if (picked.lines.some((item) => !inDepartment(item, req.department))) {
    return res.status(403).json({ error: 'آیتم متعلق به بخش دیگری است' })
  }
  let discount = null
  if (body.discount !== undefined && body.discount !== null) {
    const checked = staffDiscountInput(body.discount)
    if (checked.error) return res.status(400).json({ error: checked.error })
    discount = checked.discount
  }
  const now = new Date().toISOString()
  const guestName = orderName(body.customerName)
  const order = {
    id: randomUUID(),
    seat: seatNum,
    items: picked.lines,
    note: typeof body.note === 'string' ? body.note.slice(0, 200) : '',
    paymentType: 'unpaid',
    userId: null,
    profileId: null,
    skillName: null,
    ...(guestName ? { guestName } : {}),
    ...(discount ? { discountType: discount.type, discountValue: discount.value, discountBy: 'staff' } : {}),
    placedBy: 'staff',
    placedByName: req.staff?.name || '',
    status: 'new',
    createdAt: now,
    updatedAt: now,
  }
  priceOrder(order)
  // Checked in the same step that adds it, as a customer's: the ingredients are held from now on.
  const short = stockProblem(db, order.items)
  if (short) return res.status(409).json({ error: short, code: 'OUT_OF_STOCK' })
  db.orders.unshift(order)
  if (!(await stored(res, db))) return
  announceNewOrder(db, order, req.staff.id)
  res.status(201).json({ order: staffOrderFor(order, req) })
})

/**
 * Who ordered: the member by name, else the name a guest (or the staff, for them) gave; null only for guest orders
 * from before names were asked for (shown as anonymous).
 */
function customerNameOf(db, o) {
  return (
    (o.userId && (db.users || []).find((u) => u.id === o.userId)?.name) ||
    (o.profileId && (db.profiles || []).find((p) => p.id === o.profileId)?.name) ||
    o.guestName ||
    null
  )
}

// The customers' feedback (product owner, 2026-11-25): every order rated, newest rating first, with a summary of all
// of them (how many, the average, how many of each star). `stars` narrows the list: 'low' (one or two stars),
// 'comment' (those with a comment), or a number of stars.
app.get('/api/admin/feedback', requireAdmin, (req, res) => {
  const db = loadDb()
  const rated = departmentOrders(db.orders || [], req.department)
    .filter(o => req.window.includes(o.createdAt))
    .filter((o) => Number.isInteger(o.rating) && o.rating >= 1 && o.rating <= 5)
    .sort((a, b) => String(b.reviewedAt || b.updatedAt).localeCompare(String(a.reviewedAt || a.updatedAt)))
  const byStars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  for (const o of rated) byStars[o.rating] += 1
  const average = rated.length ? Math.round((rated.reduce((sum, o) => sum + o.rating, 0) / rated.length) * 10) / 10 : null
  const { stars } = req.query
  const shown =
    stars === 'low'
      ? rated.filter((o) => o.rating <= 2)
      : stars === 'comment'
        ? rated.filter((o) => o.review)
        : /^[1-5]$/.test(String(stars ?? ''))
          ? rated.filter((o) => o.rating === Number(stars))
          : rated
  const page = requestedPage(req, shown)
  res.json({
    summary: { count: rated.length, average, byStars, withComment: rated.filter((o) => o.review).length },
    feedback: (page ? page.items : shown).map((o) => ({
      orderId: o.id,
      rating: o.rating,
      review: o.review || '',
      reviewedAt: o.reviewedAt || o.updatedAt,
      customerName: customerNameOf(db, o),
      member: Boolean(o.userId || o.profileId),
      seat: o.seat ?? null,
      items: o.items.map((it) => ({ name: it.name, qty: it.qty })),
      total: o.total,
      orderedAt: o.createdAt,
    })),
    hasMore: page ? page.hasMore : false,
  })
})

function staffOrderFor(order, req) {
  const view = departmentOrder(order, req.department)
  if (!view) return null
  const result = staffOrder(view)
  // Pricing a ticket requires its sale total, but not the underlying recipe costs.
  if (!can(req.staff, 'profit.view')) {
    delete result.cost
    delete result.costIncomplete
    if (result.tickets) result.tickets = Object.fromEntries(
      Object.entries(result.tickets).map(([key, ticket]) => [key, { status: ticket.status }]))
  }
  return result
}

function updateTicketStatus(db, order, departments, selected, status) {
  const tickets = {}
  for (const department of departments) {
    const ticket = departmentOrder(order, department)
    const previous = ticket.status
    if (!selected || selected === department) ticket.status = status
    followOrderStatus(db, ticket, previous)
    const { status: ticketStatus, stockTaken, cost, costIncomplete } = ticket
    tickets[department] = { status: ticketStatus, stockTaken, cost, costIncomplete }
  }
  order.tickets = tickets
  order.status = combinedStatus(Object.values(tickets))
  if (order.status === 'done') {
    order.cost = Object.values(tickets).reduce((total, ticket) => total + ticket.cost, 0)
    order.costIncomplete = Object.values(tickets).some((ticket) => ticket.costIncomplete)
  } else {
    delete order.cost
    delete order.costIncomplete
  }
}

app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const order = db.orders.find((o) => o.id === req.params.id)
  const current = writableOrder(req, order)
  if (!current) return res.status(404).json({ error: 'سفارش پیدا نشد' })

  const { status } = req.body || {}
  const allowed = ['new', 'preparing', 'ready', 'done', 'cancelled']
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'وضعیت نامعتبر' })
  }

  const previous = order.status
  const departments = orderDepartments(order)
  const mixed = departments.length > 1
  if (current.splitTicket && (status === 'cancelled' || previous === 'cancelled')) {
    return res.status(409).json({ error: 'لغو یا بازگردانی سفارش مشترک از نمای همه بخش‌ها انجام می‌شود' })
  }
  const hasReadyTicket = departments.some((department) => ['ready', 'done'].includes(departmentOrder(order, department).status))
  if (status === 'cancelled' && (previous === 'ready' || previous === 'done' || hasReadyTicket) && !can(req.staff, 'orders.cancelReady')) {
    return res.status(403).json({ error: 'لغو سفارش آماده یا تحویل‌شده با مدیر است', code: 'ADMIN_FORBIDDEN' })
  }
  if (mixed) updateTicketStatus(db, order, departments, req.department, status)
  else {
    order.status = status
    followOrderStatus(db, order, previous)
  }
  order.updatedAt = new Date().toISOString()
  if (order.status === 'done' && previous !== 'done') order.deliveredAt = order.updatedAt
  else if (order.status !== 'done') delete order.deliveredAt
  if (!(await stored(res, db))) return
  res.json({ order: staffOrderFor(order, req) })
})

/** The staff add or change their own note on an order, separate from the customer's note. */
app.patch('/api/admin/orders/:id/note', requireAdmin, async (req, res) => {
  const db = loadDb()
  const order = db.orders.find((o) => o.id === req.params.id)
  const current = writableOrder(req, order)
  if (!current) return res.status(404).json({ error: 'سفارش پیدا نشد' })

  const { note } = req.body || {}
  const text = typeof note === 'string' ? note.slice(0, 500) : ''
  if (current.splitTicket) order.departmentNotes = { ...order.departmentNotes, [req.department]: text }
  else order.adminNote = text
  order.editedAt = new Date().toISOString()
  order.editedBy = 'staff'
  if (!(await stored(res, db))) return
  res.json({ order: staffOrderFor(order, req) })
})

/** The staff change how an order was paid: pos (default), cash (????), or card (???? ?? ????). */
app.patch('/api/admin/orders/:id/payment', requireAdmin, async (req, res) => {
  const db = loadDb()
  const order = db.orders.find((o) => o.id === req.params.id)
  if (!writableOrder(req, order)) return res.status(404).json({ error: 'سفارش پیدا نشد' })

  const { paymentType } = req.body || {}
  if (!PAYMENT_TYPES.includes(paymentType)) {
    return res.status(400).json({ error: '??? ?????? ???????' })
  }
  order.paymentType = paymentType
  if (order.paymentTypeDefaulted) order.paymentTypeDefaulted = false
  order.updatedAt = new Date().toISOString()
  if (!(await stored(res, db))) return
  res.json({ order: staffOrderFor(order, req) })
})

/** The states in which the staff may still change an order's items and discount (product owner, 2026-11-24). */
const STAFF_EDITABLE = ['new', 'preparing']

// The staff change an order (product owner, 2026-11-24): its items, its note and its discount, while it is new or
// being prepared. `discount` left out keeps the order's discount (its amount follows the new items); null
// removes it; `{ type, value }` replaces it with the staff's own, which also takes the place of a campaign code.
// Like a customer's change, only what the change adds must be in stock.
app.put('/api/admin/orders/:id/contents', requireAdmin, async (req, res) => {
  const db = loadDb()
  const order = db.orders.find((o) => o.id === req.params.id)
  const current = writableOrder(req, order)
  if (!current) return res.status(404).json({ error: 'سفارش پیدا نشد' })
  if (current.splitTicket || (orderDepartments(order).length > 1 && order.status !== 'new')) {
    return res.status(409).json({ error: 'ویرایش سفارش مشترک فقط پیش از شروع آماده‌سازی از نمای همه بخش‌ها انجام می‌شود' })
  }
  if (!STAFF_EDITABLE.includes(order.status)) {
    return res.status(409).json({ error: 'فقط سفارش جدید یا در حال آماده‌سازی را می‌شود ویرایش کرد' })
  }
  const body = req.body || {}
  const picked = orderLines(db, body.items)
  if (picked.error) return res.status(400).json({ error: picked.error })
  if (picked.lines.some((item) => !inDepartment(item, req.department))) {
    return res.status(403).json({ error: 'آیتم متعلق به بخش دیگری است' })
  }
  const short = stockProblem(db, picked.lines, order.id)
  if (short) return res.status(409).json({ error: short, code: 'OUT_OF_STOCK' })

  let discount
  if (body.discount !== undefined && body.discount !== null) {
    const checked = staffDiscountInput(body.discount)
    if (checked.error) return res.status(400).json({ error: checked.error })
    discount = checked.discount
  }

  order.items = picked.lines
  delete order.tickets
  if (typeof body.note === 'string') order.note = body.note.slice(0, 200)
  if (body.discount !== undefined) {
    // A new discount, or none: either way a campaign code no longer prices this order.
    clearDiscount(order)
    if (discount) Object.assign(order, { discountType: discount.type, discountValue: discount.value, discountBy: 'staff' })
  }
  priceOrder(order)
  order.updatedAt = new Date().toISOString()
  order.editedAt = order.updatedAt
  order.editedBy = 'staff'
  if (!(await stored(res, db))) return
  res.json({ order: staffOrderFor(order, req) })
})

// ---------- The store (انبار): ingredients, recipes, stock moves ----------

/** What was paid for stock coming in, from a form: whole toman, or nothing (`value: null`). */
function paidInput(raw) {
  if (raw === undefined || raw === null || raw === '' || raw === 0) return { value: null }
  const paid = Number(raw)
  if (!Number.isInteger(paid) || paid <= 0 || paid > MOST_COST) return { error: 'مبلغ خرید معتبر نیست' }
  return { value: paid }
}

/** The whole store for the panel: ingredients, each menu item's recipe and servings left, recent moves. */
function inventoryView(db, req) {
  const department = req.department
  const held = reservedStock(db)
  const available = availableStock(db)
  const ingredients = (db.ingredients || []).filter((item) => inDepartment(item, department))
    .map((i) => ({ ...i, low: i.stock <= i.lowAt, reserved: held[i.id] || 0 }))
  const items = (db.menu || []).filter((item) => inDepartment(item, department)).map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    department: departmentOf(m),
    lines: recipeOf(db, m.id)?.lines || [],
    servings: servingsLeft(db, m.id, available),
  }))
  const moves = (db.stockMoves || []).filter((move) => inDepartment(move, department) && req.window.includes(move.at)).slice(0, 150)
  if (!can(req.staff, 'expenses.view')) {
    for (const ingredient of ingredients) delete ingredient.unitCost
    for (const [i, move] of moves.entries()) {
      const copy = { ...move }
      delete copy.paid
      delete copy.unitCost
      delete copy.unitCostBefore
      moves[i] = copy
    }
  }
  return { units: UNITS, ingredients, items, moves, maxPerItem: MAX_PER_ITEM }
}

app.get('/api/admin/inventory', requireAdmin, (req, res) => {
  res.json(inventoryView(loadDb(), req))
})

app.post('/api/admin/inventory/ingredients', requireAdmin, async (req, res) => {
  const db = loadDb()
  const input = ingredientInput(req.body)
  if (input.error) return res.status(400).json({ error: input.error })
  const department = req.department ?? 'bar'
  if ((db.ingredients || []).some((i) => i.name === input.value.name && inDepartment(i, department))) {
    return res.status(400).json({ error: 'ماده‌ای با این نام هست' })
  }
  const stock = Number(req.body?.stock ?? 0)
  if (!Number.isFinite(stock) || stock < 0) return res.status(400).json({ error: 'موجودی معتبر نیست' })
  const paid = paidInput(req.body?.paid)
  if (paid.error) return res.status(400).json({ error: paid.error })
  if (paid.value && !can(req.staff, 'expenses')) return res.status(403).json({ error: 'مجوز ثبت هزینه لازم است' })
  if (paid.value && !(stock > 0)) return res.status(400).json({ error: 'برای ثبت مبلغ خرید، موجودی را هم بنویسید' })
  const now = new Date().toISOString()
  const ingredient = { id: `ing-${randomUUID().slice(0, 8)}`, ...input.value, department, stock: 0, createdAt: now, updatedAt: now }
  db.ingredients = [...(db.ingredients || []), ingredient]
  if (stock > 0) receiveStock(db, ingredient, stock, { paid: paid.value, note: 'موجودی اول', by: req.staff?.name || '' })
  if (!(await stored(res, db))) return
  res.status(201).json(inventoryView(db, req))
})

app.patch('/api/admin/inventory/ingredients/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const ingredient = (db.ingredients || []).find((i) => i.id === req.params.id && inDepartment(i, req.department))
  if (!ingredient) return res.status(404).json({ error: 'ماده پیدا نشد' })
  const input = ingredientInput(req.body, { partial: true })
  if (input.error) return res.status(400).json({ error: input.error })
  Object.assign(ingredient, input.value, { updatedAt: new Date().toISOString() })
  if (!(await stored(res, db))) return
  res.json(inventoryView(db, req))
})

// A stock change: `add` what came in (or, negative, what was thrown away), or `count` what is actually on the
// shelf (the stock becomes that, and the difference is recorded).
app.post('/api/admin/inventory/ingredients/:id/stock', requireAdmin, async (req, res) => {
  const db = loadDb()
  const ingredient = (db.ingredients || []).find((i) => i.id === req.params.id && inDepartment(i, req.department))
  if (!ingredient) return res.status(404).json({ error: 'ماده پیدا نشد' })
  const amount = Number(req.body?.amount)
  const note = String(req.body?.note || '').trim().slice(0, 120)
  if (!Number.isFinite(amount)) return res.status(400).json({ error: 'مقدار معتبر نیست' })
  // Receiving is open to the barista; counting and writing off belong to the storekeeper and the manager.
  if ((req.body?.mode === 'count' || amount < 0) && !can(req.staff, 'inventory.manage')) {
    return res.status(403).json({ error: 'شمارش و ثبت کسری با انباردار یا مدیر است', code: 'ADMIN_FORBIDDEN' })
  }
  if (req.body?.mode === 'count') {
    if (amount < 0) return res.status(400).json({ error: 'موجودی شمارش‌شده نمی‌تواند منفی باشد' })
    moveStock(db, ingredient, amount - ingredient.stock, 'counted', { note })
    // Counted: its stock is real now, and from here on it limits what can be ordered.
    delete ingredient.sample
  } else {
    if (amount === 0) return res.status(400).json({ error: 'مقدار را بنویسید' })
    // What was paid for what came in (optional): the cost moves to the weighted average, and the purchase is
    // recorded as an expense by itself (inventory.js).
    const paid = paidInput(req.body?.paid)
    if (paid.error) return res.status(400).json({ error: paid.error })
    if (paid.value && !can(req.staff, 'expenses')) return res.status(403).json({ error: 'مجوز ثبت هزینه لازم است' })
    if (paid.value && amount < 0) return res.status(400).json({ error: 'مبلغ خرید فقط برای ورود کالا است' })
    if (amount > 0) receiveStock(db, ingredient, amount, { paid: paid.value, note, by: req.staff?.name || '' })
    else moveStock(db, ingredient, amount, 'wasted', { note })
  }
  if (!(await stored(res, db))) return
  res.json(inventoryView(db, req))
})

// Removing an ingredient also takes it out of every recipe; its past moves stay in the log under its name.
app.delete('/api/admin/inventory/ingredients/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  if (!(db.ingredients || []).some((i) => i.id === req.params.id && inDepartment(i, req.department))) {
    return res.status(404).json({ error: 'ماده پیدا نشد' })
  }
  db.ingredients = db.ingredients.filter((i) => i.id !== req.params.id)
  for (const recipe of db.recipes || []) recipe.lines = recipe.lines.filter((l) => l.ingredientId !== req.params.id)
  if (!(await stored(res, db))) return
  res.json(inventoryView(db, req))
})

// A menu item's recipe: the ingredients one serving takes. An empty list removes it (the item then takes nothing
// from the store).
app.put('/api/admin/inventory/recipes/:menuId', requireAdmin, async (req, res) => {
  const db = loadDb()
  const menuId = req.params.menuId
  const item = (db.menu || []).find((m) => m.id === menuId && inDepartment(m, req.department))
  if (!item) return res.status(404).json({ error: 'آیتم منو پیدا نشد' })
  const known = new Set((db.ingredients || []).filter((i) => inDepartment(i, departmentOf(item))).map((i) => i.id))
  const lines = []
  for (const line of Array.isArray(req.body?.lines) ? req.body.lines : []) {
    const qty = Number(line?.qty)
    if (!known.has(line?.ingredientId)) return res.status(400).json({ error: 'یکی از مواد پیدا نشد' })
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: 'مقدار هر ماده باید بیشتر از صفر باشد' })
    if (lines.some((l) => l.ingredientId === line.ingredientId)) {
      return res.status(400).json({ error: 'یک ماده دو بار آمده است' })
    }
    lines.push({ ingredientId: line.ingredientId, qty: Math.round(qty * 1000) / 1000 })
  }
  db.recipes = (db.recipes || []).filter((r) => r.id !== menuId)
  if (lines.length) db.recipes.push({ id: menuId, lines, updatedAt: new Date().toISOString() })
  if (!(await stored(res, db))) return
  res.json(inventoryView(db, req))
})

function accountingData(data, req, day = null) {
  const department = req.department
  const visible = row => day ? iranDayKey(row.createdAt) === day : req.window.includes(row.createdAt)
  return {
    ...data,
    orders: departmentOrders(data.orders, department).filter(visible),
    menu: data.menu.filter(item => inDepartment(item, department)),
    ingredients: (data.ingredients || []).filter(item => inDepartment(item, department)),
    expenses: (data.expenses || []).filter(item => inDepartment(item, department) && visible(item)),
  }
}

app.get('/api/admin/accounting', requireAdmin, (req, res) => {
  const { date } = req.query
  if (date !== undefined) {
    if (req.staff.role !== 'owner') return res.status(403).json({ error: 'انتخاب تاریخ فقط برای مالک است' })
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '0001-01-01' ||
        date > req.window.today || iranDayKey(date) !== date) {
      return res.status(400).json({ error: 'تاریخ معتبر تا امروز را انتخاب کنید' })
    }
  }
  const hourly = date !== undefined || !can(req.staff, 'history.view')
  const reportDay = date ?? req.window.today
  const reportTime = date ? new Date(date + 'T12:00:00Z') : req.window.now
  const db = accountingData(loadDb(), req, hourly ? reportDay : null)
  const series = dailyAccounting(db, reportTime)
  const revenue = can(req.staff, 'revenue.view')
  const profit = can(req.staff, 'profit.view')
  const financialView = row => ({
    date: row.date, hour: row.hour, orders: row.orders, cancelled: row.cancelled,
    ...(revenue ? { revenue: row.revenue } : {}),
    ...(profit ? { profit: row.profit, estimated: row.estimated, incomplete: row.incomplete } : {}),
    ...(profit && can(req.staff, 'expenses.view') ? { cost: row.cost, expenses: row.expenses } : {}),
  })
  const today = series.at(-1)
  const todayKey = today.date

  const todayOrders = db.orders.filter(
    (o) => iranDayKey(o.createdAt) === todayKey && o.status !== 'cancelled',
  )
  const byItem = {}
  for (const order of todayOrders) {
    for (const item of order.items) {
      if (!byItem[item.name]) byItem[item.name] = { name: item.name, qty: 0, revenue: 0 }
      byItem[item.name].qty += item.qty
      byItem[item.name].revenue += item.lineTotal
    }
  }

  const topItems = Object.values(byItem)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 8)

  const activeToday = db.orders.filter(
    (o) => iranDayKey(o.createdAt) === todayKey && !['done', 'cancelled'].includes(o.status),
  ).length

  const validOrders = db.orders.filter((o) => o.status !== 'cancelled')
  // The payroll only for those whose role shows salaries (owner, accountant).
  const showSalaries = !date && can(req.staff, 'salaries.view')
  // Deactivated accounts are off the payroll.
  const salaries = (showSalaries ? (db.staff || []).filter((s) => s.active !== false &&
    (!req.department || req.department === (staffDepartment(s) ?? 'bar'))) : []).map((s) => ({
    id: s.id,
    name: s.name,
    username: s.username,
    role: s.role,
    roleLabel: (STAFF_ROLES[s.role] || STAFF_ROLES.barista).label,
    salary: s.salary || 0,
  }))
  const totalSalaries = salaries.reduce((sum, s) => sum + (s.salary || 0), 0)

  res.json({
    today: { ...financialView(today), active: activeToday },
    series: (hourly ? dailyAccounting(db, reportTime, true) : series).map(financialView),
    hourly,
    topItems: revenue ? topItems : topItems.map(({ name, qty }) => ({ name, qty })),
    totalOrders: validOrders.length,
    seatCount: db.seatCount,
    salaries,
    totalSalaries,
    showSalaries,
    canEditSalaries: !req.department && can(req.staff, 'salaries.edit'),
    // For the owner's "clear the figures" (below): how many orders it would take, and how many are still open.
    ...(!date && !req.department && can(req.staff, 'stats.reset')
      ? {
          canResetStats: true,
          orderCount: db.orders.length,
          openOrders: db.orders.filter((o) => !['done', 'cancelled'].includes(o.status)).length,
        }
      : {}),
  })
})

// —— Missions (missions.js, product owner 2026-11-24) ——

// The active missions, each with what this member sent for it last: shown on their profile.
app.get('/api/missions', requireUser, (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json({ missions: missionsForMember(loadDb(), req.user.id) })
})

// A member shows a mission done: the body is the screenshot itself (the app has already shrunk it to a JPEG).
// It waits for the staff; one in play per mission (none while one waits or after an approval).
app.post(
  '/api/missions/:id/submit',
  requireUser,
  express.raw({ type: () => true, limit: IMAGE_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const mission = (db.missions || []).find((m) => m.id === req.params.id)
    const problem = submitProblem(db, mission, req.user.id)
    if (problem) return res.status(409).json({ error: problem })
    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffMedia(body)
    if (!mime || !mime.startsWith('image/')) return res.status(400).json({ error: 'فقط عکس (JPEG، PNG، WebP) می‌شود فرستاد' })
    if (!mayStore(req.user.id, body.length)) {
      return res.status(429).json({ error: 'امروز بیش از حد فایل فرستاده‌ای؛ فردا دوباره امتحان کن' })
    }
    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing a mission screenshot failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره تصویر ممکن نشد' })
    }
    addSubmission(db, mission.id, req.user.id, { id, mime, size: body.length })
    if (!(await stored(res, db))) return
    res.status(201).json({ missions: missionsForMember(db, req.user.id) })
  },
)

/** A submission as the staff see it: who, for which mission, when, and what was decided. */
function submissionForStaff(db, s) {
  const member = (db.users || []).find((u) => u.id === s.userId)
  const mission = (db.missions || []).find((m) => m.id === s.missionId)
  return {
    id: s.id,
    missionId: s.missionId,
    missionTitle: mission?.title || 'ماموریت حذف‌شده',
    userId: s.userId,
    memberName: member?.name || 'عضو حذف‌شده',
    memberContact: member?.contact || '',
    status: s.status,
    createdAt: s.createdAt,
    reviewedAt: s.reviewedAt || null,
    reviewedBy: s.reviewedBy || null,
    reason: s.reason || null,
    xpGiven: s.xpGiven ?? null,
  }
}

// The staff's missions page: every mission with how many submissions wait and how many were approved.
app.get('/api/admin/missions', requireAdmin, (req, res) => {
  const db = loadDb()
  const subs = db.missionSubmissions || []
  res.json({
    missions: (db.missions || []).map((m) => ({
      ...m,
      pending: subs.filter((s) => s.missionId === m.id && s.status === 'pending').length,
      approved: subs.filter((s) => s.missionId === m.id && s.status === 'approved').length,
    })),
    points: activityPoints(db).mission,
  })
})

// Submissions to review: those waiting first (oldest first, as they came), then the decided ones, newest first.
app.get('/api/admin/missions/submissions', requireAdmin, (req, res) => {
  const db = loadDb()
  const subs = db.missionSubmissions || []
  const waiting = subs.filter((s) => s.status === 'pending').reverse()
  const decided = subs.filter((s) => s.status !== 'pending').slice(0, 200)
  res.json({ submissions: [...waiting, ...decided].map((s) => submissionForStaff(db, s)) })
})

// A submission's screenshot, for the staff only.
app.get('/api/admin/missions/submissions/:id/photo', requireAdmin, (req, res) => {
  const s = (loadDb().missionSubmissions || []).find((x) => x.id === req.params.id)
  const file = s ? mediaPath(s.photo) : null
  if (!file) return res.status(404).json({ error: 'تصویر پیدا نشد' })
  res.set('Cache-Control', 'private, max-age=31536000, immutable')
  res.type(s.photo.mime)
  res.sendFile(file)
})

// The staff approve (the member gets the mission activity's XP) or reject (with a reason the member sees).
app.post('/api/admin/missions/submissions/:id/review', requireAdmin, async (req, res) => {
  const db = loadDb()
  const submission = (db.missionSubmissions || []).find((s) => s.id === req.params.id)
  const error = reviewSubmission(db, submission, req.body?.decision, {
    reason: req.body?.reason,
    staffName: req.staff.name,
    credit: (member) => creditMission(db, member),
  })
  if (error) return res.status(submission ? 409 : 404).json({ error })
  const view = submissionForStaff(db, submission)
  res.locals.auditDetail = `${view.missionTitle} · ${view.memberName} · ${submission.status === 'approved' ? `تأیید (+${submission.xpGiven} XP)` : 'رد'}`
  if (!(await stored(res, db))) return
  res.json({ submission: view })
})

app.post('/api/admin/missions', requireAdmin, async (req, res) => {
  const db = loadDb()
  const input = readMissionInput(req.body)
  if (input.error) return res.status(400).json({ error: input.error })
  const mission = newMission(input.fields)
  db.missions = [mission, ...(db.missions || [])]
  res.locals.auditDetail = mission.title
  if (!(await stored(res, db))) return
  res.status(201).json({ mission })
})

// Changing a mission: its title, description, or whether members see it (off: hidden, its submissions kept).
app.patch('/api/admin/missions/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const mission = (db.missions || []).find((m) => m.id === req.params.id)
  if (!mission) return res.status(404).json({ error: 'ماموریت پیدا نشد' })
  const input = readMissionInput(req.body, mission)
  if (input.error) return res.status(400).json({ error: input.error })
  Object.assign(mission, input.fields, { updatedAt: new Date().toISOString() })
  res.locals.auditDetail = `${mission.title}${input.fields.active === undefined ? '' : mission.active ? ' · فعال' : ' · غیرفعال'}`
  if (!(await stored(res, db))) return
  res.json({ mission })
})

// Deleting a mission nobody has sent anything for (one with submissions is turned off instead, so its history
// and the XP it gave stay explained).
app.delete('/api/admin/missions/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const mission = (db.missions || []).find((m) => m.id === req.params.id)
  if (!mission) return res.status(404).json({ error: 'ماموریت پیدا نشد' })
  if ((db.missionSubmissions || []).some((s) => s.missionId === mission.id)) {
    return res.status(409).json({ error: 'برای این ماموریت تصویر فرستاده شده؛ به جای حذف، غیرفعالش کنید' })
  }
  db.missions = db.missions.filter((m) => m !== mission)
  res.locals.auditDetail = mission.title
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// The activities that earn XP and what each is worth (product owner, 2026-11-24): the owner's "امتیازها" page.
app.get('/api/admin/xp-rules', requireAdmin, (req, res) => {
  const points = activityPoints(loadDb())
  res.json({
    activities: Object.entries(ACTIVITIES).map(([key, a]) => ({ key, label: a.label, description: a.description, points: points[key] })),
  })
})

// The owner sets what activities are worth: `{ rules: { invite: 20 } }`. Only what is sent changes; points
// already given stay as they are.
app.put('/api/admin/xp-rules', requireAdmin, async (req, res) => {
  const db = loadDb()
  const checked = readActivityPoints(req.body?.rules)
  if (checked.error) return res.status(400).json({ error: checked.error })
  db.settings = { ...(db.settings || {}), xpRules: { ...(db.settings?.xpRules || {}), ...checked.rules } }
  res.locals.auditDetail = Object.entries(checked.rules)
    .map(([key, n]) => `${ACTIVITIES[key].label}: ${n}`)
    .join(' · ')
  if (!(await stored(res, db))) return
  res.json({ ok: true, points: activityPoints(db) })
})

// Where a cleared order list is kept: the data folder (PLANB_DATA_DIR on the server, as db.js reads it), so it
// outlives a release and can be put back by hand.
const RESETS_DIR = path.join(process.env.PLANB_DATA_DIR || DATA_DIR, 'resets')

// The owner clears the sales figures (product owner, 2026-11-24): every order goes, so today's sales, the daily
// charts, best sellers and the customer count (all counted from the orders) start again from zero. Members,
// chats, the menu and the stock stay. The orders are written to RESETS_DIR first; a reset that cannot keep that
// copy changes nothing.
// —— Expenses (product owner, 2026-11-25): what the café spent, each with what it was for, how much (toman), and a
// photo of its receipt if there is one. Kept newest first; only staff whose role has `expenses` (staff.js). ——
const EXPENSE_PHOTO_MAX_BYTES = 6 * 1024 * 1024
const EXPENSE_NOTE_MAX = 300
const EXPENSE_MOST = 10_000_000_000

/** An expense as the panel gets it: its photo is only whether there is one (the picture comes by its own address). */
const expenseView = (e) => ({ ...e, photo: Boolean(e.photo) })

app.get('/api/admin/expenses', requireAdmin, (req, res) => {
  const db = loadDb()
  const expenses = (db.expenses || []).filter((expense) => inDepartment(expense, req.department) && req.window.includes(expense.createdAt))
  res.json({ expenses: expenses.map(expenseView), total: expenses.reduce((sum, e) => sum + (e.amount || 0), 0) })
})

app.post('/api/admin/expenses', requireAdmin, async (req, res) => {
  const db = loadDb()
  const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, EXPENSE_NOTE_MAX) : ''
  const amount = Number(req.body?.amount)
  if (!description) return res.status(400).json({ error: 'توضیح هزینه را بنویس' })
  if (!Number.isInteger(amount) || amount <= 0 || amount > EXPENSE_MOST) return res.status(400).json({ error: 'مبلغ معتبر نیست' })
  const expense = { id: randomUUID(), description, amount, department: req.department ?? 'bar', photo: null,
    by: req.staff?.name || '', createdAt: new Date().toISOString() }
  db.expenses = [expense, ...(db.expenses || [])]
  if (!(await stored(res, db))) return
  res.status(201).json({ expense: expenseView(expense) })
})

// Buying ingredients, from the expenses page (product owner, 2026-11-29): the stock comes in, the ingredient's cost
// moves to the weighted average of what was left and what came, and the purchase is an expense by itself.
app.post('/api/admin/expenses/purchase', requireAdmin, async (req, res) => {
  const db = loadDb()
  const ingredient = (db.ingredients || []).find((i) => i.id === req.body?.ingredientId && inDepartment(i, req.department))
  if (!ingredient) return res.status(404).json({ error: 'ماده پیدا نشد' })
  const amount = Number(req.body?.amount)
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'مقدار خرید را بنویسید' })
  const paid = paidInput(req.body?.paid)
  if (paid.error || !paid.value) return res.status(400).json({ error: paid.error || 'مبلغ خرید را بنویسید' })
  const note = String(req.body?.note || '').trim().slice(0, 120)
  const { expense } = receiveStock(db, ingredient, amount, { paid: paid.value, note, by: req.staff?.name || '' })
  if (!(await stored(res, db))) return
  res.status(201).json({ expense: expenseView(expense), ingredient: costView(ingredient) })
})

/** An ingredient as the expenses page needs it: what there is of it and what one unit costs. */
const costView = (i) => ({ id: i.id, name: i.name, unit: i.unit, stock: i.stock, unitCost: typeof i.unitCost === 'number' ? i.unitCost : null })

// What the café earns (product owner, 2026-11-29): each menu item's cost and profit at today's ingredient costs,
// the profit month by month, and the ingredients with their costs (inventory.js).
app.get('/api/admin/expenses/profit', requireAdmin, (req, res) => {
  const db = accountingData(loadDb(), req)
  const profit = can(req.staff, 'profit.view')
  const monthly = profit && !req.window.days && can(req.staff, 'history.view') && can(req.staff, 'revenue.view')
  res.json({ months: monthly ? monthlyProfit(db, 12) : [], items: profit ? itemProfits(db) : [],
    ingredients: can(req.staff, 'expenses') ? db.ingredients.map(costView) : [] })
})

// An expense's photo: the body is the picture itself (the panel makes it a JPEG first). It replaces any earlier one.
app.put(
  '/api/admin/expenses/:id/photo',
  requireAdmin,
  express.raw({ type: () => true, limit: EXPENSE_PHOTO_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const expense = (db.expenses || []).find((e) => e.id === req.params.id && inDepartment(e, req.department) && req.window.includes(e.createdAt))
    if (!expense) return res.status(404).json({ error: 'هزینه پیدا نشد' })
    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffMedia(body)
    if (!mime || !mime.startsWith('image/')) return res.status(400).json({ error: 'فقط عکس (JPEG، PNG، WebP) می‌شود پیوست کرد' })
    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing an expense photo failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره عکس ممکن نشد' })
    }
    const previous = expense.photo?.id
    expense.photo = { id, mime, size: body.length }
    if (!(await stored(res, db))) return
    if (previous) dropUnnamedMedia(db, [previous])
    res.json({ expense: expenseView(expense) })
  },
)

// The photo itself, for the staff only (a receipt is not for anyone to see): the panel reads it with its token.
app.get('/api/admin/expenses/:id/photo', requireAdmin, (req, res) => {
  const expense = (loadDb().expenses || []).find((e) => e.id === req.params.id && inDepartment(e, req.department) && req.window.includes(e.createdAt))
  const file = expense?.photo ? mediaPath(expense.photo) : null
  if (!file) return res.status(404).json({ error: 'عکس پیدا نشد' })
  res.set('Cache-Control', 'private, no-store')
  res.set('X-Content-Type-Options', 'nosniff')
  res.type(expense.photo.mime)
  res.sendFile(file)
})

app.delete('/api/admin/expenses/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const expense = (db.expenses || []).find((e) => e.id === req.params.id && inDepartment(e, req.department) && req.window.includes(e.createdAt))
  if (!expense) return res.status(404).json({ error: 'هزینه پیدا نشد' })
  db.expenses = db.expenses.filter((e) => e.id !== expense.id)
  if (!(await stored(res, db))) return
  if (expense.photo?.id) dropUnnamedMedia(db, [expense.photo.id])
  res.json({ ok: true })
})

app.post('/api/admin/accounting/reset', requireAdmin, async (req, res) => {
  if (req.department) return res.status(409).json({ error: 'صفر کردن آمار فقط در نمای همه بخش‌ها انجام می‌شود' })
  const db = loadDb()
  const orders = db.orders || []
  if (!orders.length) return res.json({ removed: 0 })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  try {
    await fs.promises.mkdir(RESETS_DIR, { recursive: true, mode: 0o700 })
    await fs.promises.writeFile(path.join(RESETS_DIR, `orders-${stamp}.json`), JSON.stringify(orders), {
      flag: 'wx',
      mode: 0o600,
    })
  } catch (error) {
    console.error(`Keeping the orders before a reset failed: ${error.message}`)
    return res.status(500).json({ error: 'نسخهٔ پشتیبان سفارش‌ها ذخیره نشد؛ آمار صفر نشد.' })
  }
  db.orders = []
  if (!(await stored(res, db))) return
  res.json({ removed: orders.length })
})

app.patch('/api/admin/staff/:id/salary', requireAdmin, async (req, res) => {
  const db = loadDb()
  const staff = (db.staff || []).find((s) => s.id === req.params.id)
  if (!staff) return res.status(404).json({ error: 'پرسنل پیدا نشد' })

  const salary = Number(req.body?.salary)
  if (!Number.isFinite(salary) || salary < 0) {
    return res.status(400).json({ error: 'مبلغ حقوق نامعتبر است' })
  }

  staff.salary = Math.round(salary)
  if (!(await stored(res, db))) return
  res.json({ staff: publicStaffMember(staff, req.staff) })
})

// Signing in to the panel: a staff member's own username and password. Ten wrong tries per username or address in
// fifteen minutes and that one waits.
// —— The members' panel (dataPanel.js, product owner 2026-11-27): its own sign-in and the members' table. ——

app.post('/api/panel/login', (req, res) => {
  const result = panelLogin(req.body?.username, req.body?.password, requestIp(req))
  if (result.error) return res.status(result.status).json({ error: result.error })
  res.json({ token: result.token })
})

app.post('/api/panel/logout', (req, res) => {
  panelLogout(req.headers['x-panel-token'])
  res.json({ ok: true })
})

app.get('/api/panel/members', (req, res) => {
  if (!panelSession(req.headers['x-panel-token'])) return res.status(401).json({ error: 'دوباره وارد شوید', code: 'PANEL_SIGNED_OUT' })
  // Members' details: never kept by a browser or a proxy along the way.
  res.set('Cache-Control', 'no-store')
  const db = loadDb()
  res.json(memberRows(db, { profilesOf: (id) => findUserProfiles(db, id), botId: BOT_ID }))
})

app.post('/api/admin/login', async (req, res) => {
  const db = loadDb()
  const username = latinKeys(String(req.body?.username || '').trim()).toLowerCase()
  const password = String(req.body?.password || '')
  const keys = [`u:${username}`, `ip:${requestIp(req)}`]
  if (loginBlocked(keys)) return res.status(429).json({ error: 'تعداد تلاش زیاد بود؛ ۱۵ دقیقه دیگر دوباره امتحان کنید' })
  const staff = (db.staff || []).find((s) => String(s.username || '').toLowerCase() === username)
  const match = staff ? staffPasswordMatch(staff.passwordHash, password) : null
  if (!staff || !match) {
    noteFailedLogin(keys)
    return res.status(401).json({ error: 'نام کاربری یا رمز اشتباه است' })
  }
  if (staff.active === false) return res.status(403).json({ error: 'این حساب غیرفعال است' })
  if (staff.loginEnabled === false) {
    return res.status(403).json({ error: 'این حساب هنوز رمز ورود ندارد؛ از مالک کافه بخواهید رمز بگذارد' })
  }
  // A password still in the old hashing, or saved in Persian letters before 2026-11-24, is saved again (scrypt,
  // Latin keys) on the first sign-in with it.
  if (!staff.passwordHash.startsWith('scrypt$') || match === 'earlier') staff.passwordHash = hashStaffPassword(password)
  const token = openSession(staff, { userAgent: req.headers['user-agent'], ip: requestIp(req) })
  logStaffAction(db, staff, 'ورود به پنل')
  if (!(await stored(res, db))) return
  res.json({ token, staff: publicStaffMember(staff, staff), permissions: permissionsFor(staff) })
})

// Who is signed in on this device, and what they may do (the panel shows only those sections).
app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({
    staff: publicStaffMember(req.staff, req.staff),
    permissions: permissionsFor(req.staff),
  })
})

app.post('/api/admin/logout', requireAdmin, async (req, res) => {
  const db = loadDb()
  const staff = (db.staff || []).find((s) => s.id === req.staff.id)
  if (staff) closeSession(staff, req.headers['x-admin-token'])
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// —— Staff accounts (owner only) ——

const ROLE_OPTIONS = Object.entries(ROLES).map(([id, r]) => ({ id, label: r.label, permissions: r.permissions, access: accessSettings({ role: id }, r.permissions) }))

app.get('/api/admin/staff', requireAdmin, (req, res) => {
  const db = loadDb()
  res.json({ staff: (db.staff || []).map((s) => publicStaffMember(s, req.staff)), roles: ROLE_OPTIONS, configurable, requires })
})

// Every staff member's sessions, for the owner (product owner, 2026-11-24): each device signed in, where from,
// since when and when last used, who is online now and when each was last here. Active accounts first, then by
// who was here most recently.
app.get('/api/admin/staff/sessions', requireAdmin, (req, res) => {
  const db = loadDb()
  const now = Date.now()
  const people = (db.staff || []).map((s) => ({
    ...publicStaffMember(s, null),
    ...sessionsView(s, req.headers['x-admin-token'], now),
  }))
  people.sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      Number(b.online) - Number(a.online) ||
      String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')),
  )
  res.json({ staff: people })
})

// The owner ends one of a staff member's sessions: that device is signed out at its next request.
app.delete('/api/admin/staff/:id/sessions/:sessionId', requireAdmin, async (req, res) => {
  const db = loadDb()
  const staff = (db.staff || []).find((s) => s.id === req.params.id)
  if (!staff) return res.status(404).json({ error: 'کارمند پیدا نشد' })
  const closed = closeSessionById(staff, req.params.sessionId)
  if (!closed) return res.status(404).json({ error: 'این نشست دیگر باز نیست' })
  res.locals.auditDetail = `${staff.name} · ${closed.device || 'دستگاه ناشناس'}`
  if (!(await stored(res, db))) return
  res.json({ ok: true })
})

// The owner ends all of a staff member's sessions. Their own account keeps the device they are using.
app.delete('/api/admin/staff/:id/sessions', requireAdmin, async (req, res) => {
  const db = loadDb()
  const staff = (db.staff || []).find((s) => s.id === req.params.id)
  if (!staff) return res.status(404).json({ error: 'کارمند پیدا نشد' })
  const token = req.headers['x-admin-token']
  const before = (staff.sessions || []).length
  if (staff.id === req.staff.id) keepOnlySession(staff, token)
  else staff.sessions = []
  const closed = before - staff.sessions.length
  res.locals.auditDetail = `${staff.name} · همهٔ نشست‌ها (${closed})`
  if (!(await stored(res, db))) return
  res.json({ closed })
})

/** A staff member's username: 3–24 lower-case letters, digits, dot, dash or underscore. */
const USERNAME = /^[a-z0-9._-]{3,24}$/

app.post('/api/admin/staff', requireAdmin, async (req, res) => {
  const db = loadDb()
  const name = String(req.body?.name || '').trim().slice(0, 40)
  const username = latinKeys(String(req.body?.username || '').trim()).toLowerCase()
  const role = String(req.body?.role || '')
  const password = String(req.body?.password || '')
  if (name.length < 2) return res.status(400).json({ error: 'نام را بنویسید' })
  if (!USERNAME.test(username)) {
    return res.status(400).json({ error: 'نام کاربری ۳ تا ۲۴ حرف انگلیسی کوچک، عدد، نقطه یا خط تیره باشد' })
  }
  if ((db.staff || []).some((s) => String(s.username).toLowerCase() === username)) {
    return res.status(400).json({ error: 'این نام کاربری گرفته شده' })
  }
  if (req.body?.access !== undefined && (!validAccess(req.body.access) || ['owner', 'community'].includes(role))) return res.status(400).json({ error: 'دسترسی نامعتبر است' })
  if (!Object.hasOwn(ROLES, role)) return res.status(400).json({ error: 'نقش را انتخاب کنید' })
  if (password.length < MIN_PASSWORD) return res.status(400).json({ error: `رمز حداقل ${MIN_PASSWORD} حرف باشد` })
  const staff = {
    id: `staff-${randomUUID().slice(0, 8)}`,
    username,
    name,
    role,
    ...(req.body.access ? { access: req.body.access } : {}),
    passwordHash: hashStaffPassword(password),
    salary: 0,
    active: true,
    loginEnabled: true,
    sessions: [],
    createdAt: new Date().toISOString(),
  }
  db.staff = [...(db.staff || []), staff]
  if (!(await stored(res, db))) return
  res.status(201).json({ staff: publicStaffMember(staff, req.staff) })
})

// Changing a staff member: name, role, active, or a new password (which ends their sessions on every device).
// The café always keeps at least one active owner, and an owner cannot lock themselves out.
app.patch('/api/admin/staff/:id', requireAdmin, async (req, res) => {
  const db = loadDb()
  const staff = (db.staff || []).find((s) => s.id === req.params.id)
  if (!staff) return res.status(404).json({ error: 'کارمند پیدا نشد' })
  const body = req.body || {}
  if (body.name !== undefined && String(body.name).trim().length < 2) return res.status(400).json({ error: 'نام را بنویسید' })
  if (body.password !== undefined && String(body.password).length < MIN_PASSWORD) {
    return res.status(400).json({ error: `رمز حداقل ${MIN_PASSWORD} حرف باشد` })
  }
  if (body.active === false && staff.id === req.staff.id) {
    return res.status(400).json({ error: 'نمی‌توانید حساب خودتان را غیرفعال کنید' })
  }
  const nextRole = body.role ?? staff.role
  if (body.access !== undefined && (!validAccess(body.access) || ['owner', 'community'].includes(nextRole))) {
    return res.status(400).json({ error: 'دسترسی نامعتبر است' })
  }
  const otherOwners = (db.staff || []).filter((s) => s.id !== staff.id && s.role === 'owner' && s.active !== false)
  if (nextRole === 'owner' && body.active === false && !otherOwners.length) {
    return res.status(400).json({ error: 'کافه باید دست‌کم یک مالک فعال داشته باشد' })
  }
  if (body.role !== undefined) {
    if (typeof body.role !== 'string' || !Object.hasOwn(ROLES, body.role)) return res.status(400).json({ error: 'نقش نامعتبر است' })
    if (staff.role === 'owner' && body.role !== 'owner' && otherOwners.length === 0) {
      return res.status(400).json({ error: 'کافه باید دست‌کم یک مالک فعال داشته باشد' })
    }
    if (body.role !== staff.role) delete staff.access
    staff.role = body.role
  }
  if (body.access !== undefined) staff.access = body.access
  if (body.active !== undefined) {
    const active = body.active !== false
    staff.active = active
    if (!active) staff.sessions = []
  }
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 40)
    staff.name = name
  }
  if (body.password !== undefined) {
    const password = String(body.password)
    staff.passwordHash = hashStaffPassword(password)
    staff.loginEnabled = true
    // Signed out everywhere, except this device when it is their own account.
    if (staff.id === req.staff.id) keepOnlySession(staff, req.headers['x-admin-token'])
    else staff.sessions = []
  }
  if (!(await stored(res, db))) return
  res.json({ staff: publicStaffMember(staff, req.staff) })
})

// The panel's log: who changed what, newest first.
app.get('/api/admin/audit', requireAdmin, (req, res) => {
  const db = loadDb()
  const roleLabel = (r) => ROLES[r]?.label || r
  res.json({ entries: (db.staffAudit || []).slice(0, 300).map((e) => ({ ...e, roleLabel: roleLabel(e.role) })) })
})

app.patch('/api/admin/config', requireAdmin, async (req, res) => {
  const db = loadDb()
  const seatCount = Number(req.body?.seatCount)
  if (!seatCount || seatCount < 1 || seatCount > 200) {
    return res.status(400).json({ error: 'تعداد صندلی نامعتبر' })
  }
  db.seatCount = seatCount
  if (!(await stored(res, db))) return
  res.json({ seatCount })
})

app.get('/api/admin/profiles', requireAdmin, (req, res) => {
  const db = loadDb()
  const profiles = db.profiles || []
  const page = requestedPage(req, profiles)
  res.json({ profiles: page ? page.items : profiles, hasMore: page ? page.hasMore : false })
})

app.patch('/api/admin/profiles/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const profile = (db.profiles || []).find((p) => p.id === req.params.id)
  if (!profile) return res.status(404).json({ error: 'پروفایل پیدا نشد' })

  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
    profile.name = req.body.name.trim().slice(0, 40)
  }
  if (typeof req.body?.contact === 'string' && req.body.contact.trim()) {
    profile.contact = req.body.contact.trim().slice(0, 80)
  }
  if (typeof req.body?.skillName === 'string' && req.body.skillName.trim()) {
    profile.skillName = req.body.skillName.trim()
  }
  if (req.body?.answers && typeof req.body.answers === 'object') {
    profile.answers = req.body.answers
  }
  if (typeof req.body?.approved === 'boolean') {
    profile.approved = req.body.approved
  }
  profile.updatedAt = new Date().toISOString()
  saveDb(db)
  res.json({ profile })
})

// Test accounts for trying chat, presence and Doz without a second person. They are ordinary members with a
// complete profile, flagged `testUser` and `alwaysOnline`, with no password: nobody can sign in as them, they
// never answer, and they are only ever created by this admin route (never on their own, never at start-up).
const TEST_USER_NAMES = ['نیلوفر (تست)', 'آرش (تست)', 'مهسا (تست)', 'کیان (تست)']

function publishAlwaysOnline(db) {
  setAlwaysOnline((db.users || []).filter((u) => u.alwaysOnline).map((u) => u.id))
}

app.post('/api/admin/test-users', requireAdmin, (req, res) => {
  const db = loadDb()
  if (!Array.isArray(db.users)) db.users = []
  if (!Array.isArray(db.profiles)) db.profiles = []
  const now = new Date().toISOString()
  TEST_USER_NAMES.forEach((name, i) => {
    if (db.users.some((u) => u.testUser && u.name === name)) return
    const skillDef = skillCatalog[i % skillCatalog.length]
    const avatar = buildAvatar(skillDef, name)
    const user = {
      id: randomUUID(),
      name,
      contact: `test-online-${i + 1}@planb.test`,
      passwordHash: null,
      token: makeToken(),
      avatar,
      skillId: skillDef.id,
      skillName: skillDef.name,
      testUser: true,
      alwaysOnline: true,
      createdAt: now,
      lastLoginAt: now,
    }
    db.users.push(user)
    db.profiles.push({
      id: randomUUID(),
      userId: user.id,
      name,
      contact: user.contact,
      skillId: skillDef.id,
      skillName: skillDef.name,
      avatar,
      answers: { note: 'حساب آزمایشی' },
      profileComplete: true,
      approved: true,
      testUser: true,
      createdAt: now,
    })
  })
  saveDb(db)
  publishAlwaysOnline(db)
  res.json({
    testUsers: db.users.filter((u) => u.testUser).map((u) => ({ id: u.id, name: u.name, skillName: u.skillName })),
  })
})

app.delete('/api/admin/test-users', requireAdmin, (req, res) => {
  const db = loadDb()
  const ids = new Set((db.users || []).filter((u) => u.testUser).map((u) => u.id))
  db.users = (db.users || []).filter((u) => !ids.has(u.id))
  db.profiles = (db.profiles || []).filter((p) => !ids.has(p.userId))
  db.conversations = (db.conversations || []).filter(
    (c) => !(c.userIds || []).some((id) => ids.has(id)),
  )
  saveDb(db)
  publishAlwaysOnline(db)
  res.json({ removed: ids.size })
})

app.delete('/api/admin/profiles/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const before = (db.profiles || []).length
  db.profiles = (db.profiles || []).filter((p) => p.id !== req.params.id)
  if (db.profiles.length === before) return res.status(404).json({ error: 'پروفایل پیدا نشد' })
  saveDb(db)
  res.json({ ok: true })
})

app.get('/api/admin/projects', requireAdmin, (_req, res) => {
  const db = loadDb()
  res.json({ projects: db.projects || [] })
})

app.patch('/api/admin/projects/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })

  if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
    project.title = req.body.title.trim().slice(0, 80)
  }
  if (typeof req.body?.description === 'string' && req.body.description.trim().length >= 10) {
    project.description = req.body.description.trim().slice(0, 800)
  }
  if (Array.isArray(req.body?.neededSkills)) {
    project.neededSkills = req.body.neededSkills.map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
  }
  if (typeof req.body?.approved === 'boolean') {
    project.approved = req.body.approved
  }
  if (req.body?.status === 'open' || req.body?.status === 'closed') {
    project.status = req.body.status
  }
  project.updatedAt = new Date().toISOString()
  saveDb(db)
  res.json({ project })
})

app.delete('/api/admin/projects/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const before = (db.projects || []).length
  db.projects = (db.projects || []).filter((p) => p.id !== req.params.id)
  if (db.projects.length === before) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  saveDb(db)
  res.json({ ok: true })
})

app.post('/api/admin/projects/:id/invite', requireAdmin, (req, res) => {
  const db = loadDb()
  const project = (db.projects || []).find((p) => p.id === req.params.id)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  if (project.approved === false) {
    return res.status(400).json({ error: 'اول پروژه را تایید کنید، بعد دعوت بفرستید' })
  }

  const toProfileId = typeof req.body?.toProfileId === 'string' ? req.body.toProfileId : ''
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 400) : ''
  const target = (db.profiles || []).find((p) => p.id === toProfileId)
  if (!target) return res.status(404).json({ error: 'پروفایل پیدا نشد' })
  if (!target.userId) return res.status(400).json({ error: 'این پروفایل اکانت ندارد' })
  if (target.userId === project.ownerId) {
    return res.status(400).json({ error: 'صاحب پروژه را نمی‌توان دعوت کرد' })
  }

  const alreadyMember = (project.members || []).some((m) => m.userId === target.userId)
  if (alreadyMember) return res.status(400).json({ error: 'این فرد عضو پروژه است' })

  const pending = (project.invites || []).some(
    (i) => i.toUserId === target.userId && i.status === 'pending',
  )
  if (pending) return res.status(400).json({ error: 'دعوت قبلی هنوز در انتظار است' })

  const invite = {
    id: randomUUID(),
    toUserId: target.userId,
    toProfileId: target.id,
    toName: target.name,
    toSkillName: target.skillName || null,
    message: message || `دعوت ادمین به همکاری در پروژه «${project.title}»`,
    status: 'pending',
    approved: true,
    createdAt: new Date().toISOString(),
  }

  if (!Array.isArray(project.invites)) project.invites = []
  project.invites.unshift(invite)
  saveDb(db)
  notifyMember(userById(db, target.userId), 'projectInvite', { fromName: 'کافه پلن بی', projectTitle: project.title })
  res.status(201).json({ invite, project })
})

app.get('/api/admin/invites', requireAdmin, (req, res) => {
  const db = loadDb()
  const invites = []
  for (const project of db.projects || []) {
    for (const invite of project.invites || []) {
      invites.push({
        ...invite,
        projectId: project.id,
        projectTitle: project.title,
        ownerName: project.ownerName,
        type: 'project',
      })
    }
  }
  for (const proposal of db.proposals || []) {
    invites.push({
      id: proposal.id,
      type: 'collab',
      fromName: proposal.fromName,
      fromContact: proposal.fromContact,
      toName: proposal.toName,
      message: proposal.message,
      status: proposal.status,
      approved: proposal.approved !== false,
      createdAt: proposal.createdAt,
      projectId: null,
      projectTitle: 'پیشنهاد همکاری',
      ownerName: proposal.fromName,
    })
  }
  invites.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const page = requestedPage(req, invites)
  res.json({ invites: page ? page.items : invites, hasMore: page ? page.hasMore : false })
})

app.patch('/api/admin/invites/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : ''
  const type = req.body?.type === 'collab' ? 'collab' : 'project'

  if (type === 'collab') {
    const proposal = (db.proposals || []).find((p) => p.id === req.params.id)
    if (!proposal) return res.status(404).json({ error: 'دعوت پیدا نشد' })
    if (typeof req.body?.message === 'string' && req.body.message.trim().length >= 5) {
      proposal.message = req.body.message.trim().slice(0, 500)
    }
    if (['new', 'read', 'accepted', 'declined'].includes(req.body?.status)) {
      proposal.status = req.body.status
    }
    if (typeof req.body?.approved === 'boolean') {
      proposal.approved = req.body.approved
    }
    proposal.updatedAt = new Date().toISOString()
    saveDb(db)
    return res.json({ invite: proposal })
  }

  const project = (db.projects || []).find((p) => p.id === projectId)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  const invite = (project.invites || []).find((i) => i.id === req.params.id)
  if (!invite) return res.status(404).json({ error: 'دعوت پیدا نشد' })

  if (typeof req.body?.message === 'string' && req.body.message.trim().length >= 3) {
    invite.message = req.body.message.trim().slice(0, 400)
  }
  if (['pending', 'accepted', 'declined'].includes(req.body?.status)) {
    invite.status = req.body.status
  }
  if (typeof req.body?.approved === 'boolean') {
    invite.approved = req.body.approved
  }
  invite.updatedAt = new Date().toISOString()
  saveDb(db)
  res.json({ invite, projectId: project.id })
})

app.delete('/api/admin/invites/:id', requireAdmin, (req, res) => {
  const db = loadDb()
  const projectId = typeof req.query?.projectId === 'string' ? req.query.projectId : ''
  const type = req.query?.type === 'collab' ? 'collab' : 'project'

  if (type === 'collab') {
    const before = (db.proposals || []).length
    db.proposals = (db.proposals || []).filter((p) => p.id !== req.params.id)
    if (db.proposals.length === before) return res.status(404).json({ error: 'دعوت پیدا نشد' })
    saveDb(db)
    return res.json({ ok: true })
  }

  const project = (db.projects || []).find((p) => p.id === projectId)
  if (!project) return res.status(404).json({ error: 'پروژه پیدا نشد' })
  const before = (project.invites || []).length
  project.invites = (project.invites || []).filter((i) => i.id !== req.params.id)
  if (project.invites.length === before) return res.status(404).json({ error: 'دعوت پیدا نشد' })
  saveDb(db)
  res.json({ ok: true })
})

/** How many chats one person may pin to the top of their list. */
/** Lists a screen shows are sent a page at a time: this many rows, and chat messages in pages of their own size. */
const PAGE_SIZE = 50
const MESSAGE_PAGE_SIZE = 80
/** At most this many rows in one answer: a screen that has scrolled through several pages refreshes them at once. */
const MAX_PAGE_ROWS = 500

/**
 * One page of `items` when the request asks for pages (`?limit=`, and `?offset=` for the later ones), with
 * whether more follow; otherwise null, and the route sends the whole list as before. Several screens look
 * people or chats up in a whole list rather than show it, and those keep asking without `limit`.
 */
function requestedPage(req, items) {
  if (req.query.limit === undefined) return null
  const limit = Math.min(MAX_PAGE_ROWS, Math.max(1, Number.parseInt(req.query.limit, 10) || PAGE_SIZE))
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0)
  return { items: items.slice(offset, offset + limit), hasMore: offset + limit < items.length }
}

const MAX_PINNED_THREADS = 3

/**
 * The messages of a conversation that one person still has. "Delete for me" does not remove anything from the
 * other person: it records when I cleared the chat (`hiddenFor[me]`), and I only see what came after that.
 */
function visibleMessages(conv, userId) {
  const cut = conv.hiddenFor?.[userId] ? new Date(conv.hiddenFor[userId]).getTime() : 0
  const messages = conv.messages || []
  return cut ? messages.filter((m) => new Date(m.createdAt).getTime() > cut) : messages
}

/** A chat I deleted for myself stays off my list until something new arrives in it. */
function hiddenFromList(conv, userId) {
  return Boolean(conv.hiddenFor?.[userId]) && visibleMessages(conv, userId).length === 0
}

function pinnedCount(db, userId) {
  return (db.conversations || []).filter((c) => c.pinnedBy?.[userId] && !hiddenFromList(c, userId)).length
}

app.get('/api/social/threads', requireUser, (req, res) => {
  const db = loadDb()
  if (syncSocialFromLegacy(db)) saveDb(db)

  const myId = req.user.id
  const hidden = hiddenFrom(db, myId)
  const threads = (db.conversations || [])
    .filter((c) => (c.userIds || []).includes(myId) && !hiddenFromList(c, myId))
    // A chat with someone either of us blocked is off the list (and out of the badges) until it is lifted.
    .filter((c) => !(c.userIds || []).some((id) => id !== myId && hidden.has(id)))
    // Games against the computer are played from the games page; they are not chats (2026-11-23).
    .filter((c) => !(c.userIds || []).includes(BOT_ID))
    .map((c) => {
      const peerId = (c.userIds || []).find((id) => id !== myId)
      if (!peerId) return null
      const messages = visibleMessages(c, myId)
      const last = messages[messages.length - 1] || null
      const readAt = c.readAt?.[myId] ? new Date(c.readAt[myId]).getTime() : 0
      // Doz games are not chat bubbles (they have their own "your turn" badge), so they are never "unread".
      const unread = messages.filter(
        (m) =>
          m.fromUserId !== myId &&
          m.type !== 'game' &&
          !m.readAt &&
          new Date(m.createdAt).getTime() > readAt,
      ).length
      let preview = 'شروع گفتگو'
      if (last?.type === 'text') preview = last.text
      if (last?.type === 'card') preview = last.card?.title || 'کارت دعوت'
      if (last?.type === 'media') preview = last.media?.kind === 'video' ? '🎬 ویدیو' : '📷 عکس'
      if (last?.type === 'voice') preview = '🎤 پیام صوتی'
      if (last?.type === 'file') preview = `📎 ${last.file?.name || 'فایل'}`
      if (last?.type === 'game' && gameKind(last.game) !== 'doz') {
        const name = GAME_NAMES[gameKind(last.game)] || 'بازی'
        preview = last.game.status === 'finished' ? `نتیجه بازی ${name}` : `بازی ${name} در جریان`
      } else if (last?.type === 'game') {
        const st = last.game?.status
        preview =
          st === 'pending'
            ? 'درخواست بازی دوز'
            : st === 'active'
              ? 'بازی دوز در جریان'
              : st === 'finished'
                ? 'نتیجه بازی دوز'
                : 'بازی دوز'
      }
      // The latest game of each kind: any of them can be waiting for my move.
      const myMove = latestGames(messages).some((m) => awaitsMove(m.game, myId))
      return {
        peer: peerPreview(db, peerId),
        updatedAt: c.updatedAt || c.createdAt,
        unread,
        preview,
        // A Doz game with this person is waiting for my move, and they are online so it can be played now.
        dozTurn: myMove && isOnline(peerId),
        // My own settings for this chat; the other person's are theirs and are not sent.
        pinnedAt: c.pinnedBy?.[myId] || null,
        muted: Boolean(c.mutedBy?.[myId]),
      }
    })
    .filter(Boolean)
    // Pinned chats first (the one pinned first on top), then the most recently active.
    .sort((a, b) => {
      if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1
      if (a.pinnedAt && b.pinnedAt) return String(a.pinnedAt).localeCompare(String(b.pinnedAt))
      return String(b.updatedAt).localeCompare(String(a.updatedAt))
    })

  const loud = threads.filter((t) => !t.muted)
  // Looking for a chat happens here, over all of them, so a page never hides a match: by the person's name or
  // by what the latest message says.
  const wanted = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : ''
  const shown = wanted
    ? threads.filter((t) => t.peer.name.includes(wanted) || (t.preview || '').includes(wanted))
    : threads
  const page = requestedPage(req, shown)
  res.json({
    threads: page ? page.items : shown,
    hasMore: page ? page.hasMore : false,
    // How many chats there are at all, whatever the search: the list's "no chats yet" depends on it.
    chatCount: threads.length,
    // A muted chat still shows its own unread mark, but does not count towards the badges.
    unreadTotal: loud.reduce((n, t) => n + (t.unread || 0), 0),
    dozTurnTotal: loud.filter((t) => t.dozTurn).length,
    // Whether one more chat can be pinned (three at most).
    canPinMore: threads.filter((t) => t.pinnedAt).length < MAX_PINNED_THREADS,
  })
})

/** The conversation with `peerId`, or null when that person does not exist. */
function conversationWith(db, req) {
  const peerId = req.params.peerId
  if (peerId === req.user.id || !(db.users || []).some((u) => u.id === peerId)) return null
  return ensureConversation(db, req.user.id, peerId)
}

app.put('/api/social/threads/:peerId/pin', requireUser, (req, res) => {
  const db = loadDb()
  const conv = conversationWith(db, req)
  if (!conv) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const pinned = req.body?.pinned !== false
  conv.pinnedBy = conv.pinnedBy || {}
  if (pinned && !conv.pinnedBy[req.user.id]) {
    if (pinnedCount(db, req.user.id) >= MAX_PINNED_THREADS) {
      return res.status(409).json({ error: 'حداکثر سه گفتگو را می‌توانی سنجاق کنی؛ اول یکی را بردار' })
    }
    conv.pinnedBy[req.user.id] = new Date().toISOString()
  } else if (!pinned) {
    delete conv.pinnedBy[req.user.id]
  }
  saveDb(db)
  res.json({ pinned: Boolean(conv.pinnedBy[req.user.id]) })
})

app.put('/api/social/threads/:peerId/mute', requireUser, (req, res) => {
  const db = loadDb()
  const conv = conversationWith(db, req)
  if (!conv) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  conv.mutedBy = conv.mutedBy || {}
  if (req.body?.muted !== false) conv.mutedBy[req.user.id] = true
  else delete conv.mutedBy[req.user.id]
  saveDb(db)
  res.json({ muted: Boolean(conv.mutedBy[req.user.id]) })
})

// Deleting a chat. `scope=me`: it leaves my list and I lose its history; the other person keeps theirs, and a
// new message brings the chat back to me from that point. `scope=both`: every message is removed for both.
app.delete('/api/social/threads/:peerId', requireUser, (req, res) => {
  const db = loadDb()
  const conv = conversationWith(db, req)
  if (!conv) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const now = new Date().toISOString()
  const mine = req.user.id
  conv.hiddenFor = conv.hiddenFor || {}
  if (req.query.scope === 'both') {
    // Invite cards are rebuilt from proposals and project invites when missing; these stay deleted.
    conv.removedCardRefs = [
      ...new Set([...(conv.removedCardRefs || []), ...conv.messages.map((m) => m.card?.refId).filter(Boolean)]),
    ]
    const mediaIds = conv.messages.flatMap((m) => [m.media?.id, m.voice?.id, m.file?.id]).filter(Boolean)
    conv.messages = []
    for (const userId of conv.userIds || []) conv.hiddenFor[userId] = now
    conv.pinnedBy = {}
    notifyConversation(conv, null)
    dropUnnamedMedia(db, mediaIds)
  } else {
    conv.hiddenFor[mine] = now
    // Whatever was unread is gone with the history, and a deleted chat is no longer pinned.
    markReadThrough(conv, mine, now)
    if (conv.pinnedBy) delete conv.pinnedBy[mine]
  }
  saveDb(db)
  res.json({ ok: true })
})

/**
 * The newest MESSAGE_PAGE_SIZE chat messages, or the ones just before `beforeId`, oldest first. Games are not
 * chat bubbles and are sent apart, so they neither take up a page nor end one.
 */
function messagePage(all, beforeId) {
  const chat = all.filter((m) => m.type !== 'game')
  let end = chat.length
  if (typeof beforeId === 'string' && beforeId) {
    const at = chat.findIndex((m) => m.id === beforeId)
    if (at !== -1) end = at
  }
  const start = Math.max(0, end - MESSAGE_PAGE_SIZE)
  const messages = chat.slice(start, end)
  const inPage = new Set(messages.map((m) => m.id))
  const byId = new Map(chat.map((m) => [m.id, m]))
  const replyTargets = [
    ...new Set(messages.map((m) => m.replyToId).filter((id) => id && !inPage.has(id) && byId.has(id))),
  ].map((id) => byId.get(id))
  return { messages, hasMore: start > 0, replyTargets }
}

/** The Doz tally between me and the other person over every finished game; X is whoever started that game. */
function dozScoreFor(messages, myId) {
  const tally = { mine: 0, theirs: 0, draws: 0 }
  for (const { game: g } of messages) {
    if (!g || gameKind(g) !== 'doz' || g.status !== 'finished' || !g.winner) continue
    if (g.winner === 'draw') tally.draws += 1
    else if ((g.winner === 'X' ? g.challengerId : g.opponentId) === myId) tally.mine += 1
    else tally.theirs += 1
  }
  return tally
}

app.get('/api/social/threads/:peerId', requireUser, (req, res) => {
  const db = loadDb()
  if (syncSocialFromLegacy(db)) saveDb(db)

  const peerId = req.params.peerId
  if (peerId === req.user.id) {
    return res.status(400).json({ error: 'گفتگو با خودت ممکن نیست' })
  }
  const peerUser = (db.users || []).find((u) => u.id === peerId)
  if (!peerUser) return res.status(404).json({ error: 'کاربر پیدا نشد' })

  // Opening a chat does not read it: the browser reports what was actually on screen (POST …/read).
  const conv = ensureConversation(db, req.user.id, peerId)
  const myId = req.user.id
  // While a block stands, the chat shows nothing (its messages are kept for when it is lifted).
  const blocked = blockBetween(db, myId, peerId)
  if (blocked) {
    return res.json({
      peer: { ...peerPreview(db, peerId), online: false, lastSeenAt: null, avatar: null },
      blocked,
      messages: [],
      hasMore: false,
      replyTargets: [],
      games: [],
      dozScore: { mine: 0, theirs: 0, draws: 0 },
      readAt: null,
      peerReadAt: null,
    })
  }
  const all = visibleMessages(conv, myId)
  const page = messagePage(all, req.query.before)
  res.json({
    blocked: null,
    peer: peerPreview(db, peerId),
    messages: page.messages,
    // Older messages wait to be asked for with `?before=<the oldest one here>`.
    hasMore: page.hasMore,
    // Messages this page answers that are further back, so a reply can still say what it answers.
    replyTargets: page.replyTargets,
    // The board and the score come from every game ever played here, not only from this page.
    games: latestGames(all),
    dozScore: dozScoreFor(all, myId),
    readAt: conv.readAt?.[myId] || null,
    peerReadAt: conv.readAt?.[peerId] || null,
  })
})

/** A search inside a chat returns at most this many messages, the most recent first. */
const MESSAGE_SEARCH_LIMIT = 50

// Searching inside a chat (product owner, 2026-11-24): every message I can see in it whose text, or whose file's
// name, holds `q` (ignoring case), newest first. Only what the result list shows is sent; opening one reads the
// chat's own pages. Always read fresh: the answer is not kept by the browser.
app.get('/api/social/threads/:peerId/search', requireUser, (req, res) => {
  res.set('Cache-Control', 'no-store')
  const db = loadDb()
  const peerId = req.params.peerId
  if (peerId === req.user.id) return res.status(400).json({ error: 'گفتگو با خودت ممکن نیست' })
  if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const wanted = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 80) : ''
  // While a block stands the chat shows nothing, and neither does its search.
  if (!wanted || blockBetween(db, req.user.id, peerId)) return res.json({ messages: [] })

  // Looked up, not made: a search does not start a conversation.
  const key = conversationKey(req.user.id, peerId)
  const conv = (db.conversations || []).find((c) => c.key === key)
  const found = (conv ? visibleMessages(conv, req.user.id) : [])
    .filter((m) => {
      const text = m.type === 'text' ? m.text : m.type === 'file' ? m.file?.name : ''
      return Boolean(text) && String(text).toLowerCase().includes(wanted)
    })
    .slice(-MESSAGE_SEARCH_LIMIT)
    .reverse()
  res.json({
    messages: found.map((m) => ({
      id: m.id,
      fromUserId: m.fromUserId,
      createdAt: m.createdAt,
      type: m.type,
      ...(m.type === 'text' ? { text: m.text } : { file: { name: m.file?.name || '' } }),
    })),
  })
})

app.post('/api/social/threads/:peerId/read', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const conv = ensureConversation(db, req.user.id, peerId)
  const message = conv.messages.find((m) => m.id === req.body?.messageId)
  if (!message) return res.status(404).json({ error: 'پیام پیدا نشد' })
  if (markReadThrough(conv, req.user.id, message.createdAt)) {
    saveDb(db)
    // The sender's open chat picks up the new read state; the reader's badges update too.
    notifyConversation(conv, null)
  }
  res.json({ readAt: conv.readAt[req.user.id] || null })
})

// Viewport diagnostics from the chat page on a developer's machine (SocialChatPage: reportViewport, sent only
// when the page's address is localhost). Logged, never stored; ignored from anywhere but this machine.
app.post('/api/debug/viewport', express.text({ type: () => true, limit: '4kb' }), (req, res) => {
  const ip = String(req.socket?.remoteAddress || '')
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') console.log(`[viewport] ${String(req.body).slice(0, 600)}`)
  res.status(204).end()
})

// The computer only plays: no messages, photos, voices or files go to it.
app.post(
  ['messages', 'media', 'voice', 'file'].map((what) => `/api/social/threads/:peerId/${what}`),
  (req, res, next) => (req.params.peerId === BOT_ID ? res.status(403).json({ error: 'به کامپیوتر نمی‌شود پیام داد؛ فقط بازی' }) : next()),
)

app.post('/api/social/threads/:peerId/messages', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  if (peerId === req.user.id) {
    return res.status(400).json({ error: 'پیام به خودت ممکن نیست' })
  }
  const peerUser = (db.users || []).find((u) => u.id === peerId)
  if (!peerUser) return res.status(404).json({ error: 'کاربر پیدا نشد' })

  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1000) : ''
  if (text.length < 1) return res.status(400).json({ error: 'متن پیام خالی است' })

  // A reply only names the message it answers; the chat shows that message as it is now (edited or gone).
  const conv = ensureConversation(db, req.user.id, peerId)
  const replyToId = typeof req.body?.replyToId === 'string' ? req.body.replyToId : ''
  if (replyToId && !conv.messages.some((m) => m.id === replyToId)) {
    return res.status(400).json({ error: 'پیامی که به آن پاسخ می‌دهی پیدا نشد' })
  }

  const { message } = pushChatMessage(db, req.user.id, peerId, {
    type: 'text',
    text,
    ...(replyToId ? { replyToId } : {}),
  })
  // Whoever sends a message is at the end of the chat: what came before it is read.
  markReadThrough(conv, req.user.id, message.createdAt)
  saveDb(db)
  res.status(201).json({ message })
})

/** A whole number from a query value within [0, max], or null. */
function sizeParam(value, max) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 && n <= max ? n : null
}

// A photo or a video in a chat. The body is the file itself (not JSON); the query says its size on screen
// (`w`, `h`), a video's length in seconds (`d`) and, for a reply, `replyToId`. The browser has already shrunk a
// photo; the server checks what the file is from its bytes and how big it is.
app.post(
  '/api/social/threads/:peerId/media',
  requireUser,
  express.raw({ type: () => true, limit: VIDEO_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const peerId = req.params.peerId
    if (peerId === req.user.id) return res.status(400).json({ error: 'پیام به خودت ممکن نیست' })
    if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })

    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffMedia(body)
    if (!mime) return res.status(400).json({ error: 'فقط عکس (JPEG، PNG، WebP) یا ویدیو (MP4، MOV، WebM) می‌شود فرستاد' })
    const kind = kindOf(mime)
    if (kind === 'image' && body.length > IMAGE_MAX_BYTES) {
      return res.status(413).json({ error: 'عکس بیش از حد بزرگ است' })
    }
    const duration = kind === 'video' ? sizeParam(req.query.d, VIDEO_MAX_SECONDS + 1) : null
    if (kind === 'video' && Number(req.query.d) > VIDEO_MAX_SECONDS + 1) {
      return res.status(400).json({ error: `ویدیو حداکثر ${VIDEO_MAX_SECONDS} ثانیه می‌تواند باشد` })
    }

    const conv = ensureConversation(db, req.user.id, peerId)
    const replyToId = typeof req.query.replyToId === 'string' ? req.query.replyToId : ''
    if (replyToId && !conv.messages.some((m) => m.id === replyToId)) {
      return res.status(400).json({ error: 'پیامی که به آن پاسخ می‌دهی پیدا نشد' })
    }
    if (!mayStore(req.user.id, body.length)) {
      return res.status(429).json({ error: 'امروز بیش از حد عکس و ویدیو فرستاده‌ای؛ فردا دوباره امتحان کن' })
    }

    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing a chat file failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره فایل ممکن نشد' })
    }
    const media = {
      id,
      kind,
      mime,
      size: body.length,
      width: sizeParam(req.query.w, 10000),
      height: sizeParam(req.query.h, 10000),
      ...(duration ? { duration } : {}),
    }
    const { message } = pushChatMessage(db, req.user.id, peerId, {
      type: 'media',
      media,
      ...(replyToId ? { replyToId } : {}),
    })
    markReadThrough(conv, req.user.id, message.createdAt)
    if (!(await stored(res, db))) return
    res.status(201).json({ message })
  },
)

// A voice message, as in Belavo: the body is the recording itself; the query says its length in seconds (`d`),
// its waveform (`b`: up to 96 heights from 0 to 99, comma-separated, measured while recording) and, for a reply,
// `replyToId`. One second to two minutes, at most 10 MB.
app.post(
  '/api/social/threads/:peerId/voice',
  requireUser,
  express.raw({ type: () => true, limit: VOICE_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const peerId = req.params.peerId
    if (peerId === req.user.id) return res.status(400).json({ error: 'پیام به خودت ممکن نیست' })
    if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })

    const body = Buffer.isBuffer(req.body) ? req.body : null
    const mime = sniffVoice(body)
    if (!mime) return res.status(400).json({ error: 'این صدا ضبط نشد؛ دوباره امتحان کن' })
    const duration = Math.round(Number(req.query.d) * 10) / 10
    if (!Number.isFinite(duration) || duration < VOICE_MIN_SECONDS || duration > VOICE_MAX_SECONDS + 1) {
      return res.status(400).json({ error: 'پیام صوتی باید بین یک ثانیه و دو دقیقه باشد' })
    }
    const bars = String(req.query.b || '')
      .split(',')
      .slice(0, 96)
      .map((v) => Math.min(99, Math.max(0, Math.round(Number(v)))))
      .filter((v) => Number.isFinite(v))

    const conv = ensureConversation(db, req.user.id, peerId)
    const replyToId = typeof req.query.replyToId === 'string' ? req.query.replyToId : ''
    if (replyToId && !conv.messages.some((m) => m.id === replyToId)) {
      return res.status(400).json({ error: 'پیامی که به آن پاسخ می‌دهی پیدا نشد' })
    }
    if (!mayStore(req.user.id, body.length)) {
      return res.status(429).json({ error: 'امروز بیش از حد فایل فرستاده‌ای؛ فردا دوباره امتحان کن' })
    }
    let id
    try {
      id = await storeMedia(body, mime)
    } catch (error) {
      console.error(`Storing a voice message failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره پیام صوتی ممکن نشد' })
    }
    const { message } = pushChatMessage(db, req.user.id, peerId, {
      type: 'voice',
      voice: { id, mime, size: body.length, duration, bars },
      ...(replyToId ? { replyToId } : {}),
    })
    markReadThrough(conv, req.user.id, message.createdAt)
    if (!(await stored(res, db))) return
    res.status(201).json({ message })
  },
)

// A document in a chat (PDF, Word, Excel, a zip…): the body is the file; the query gives its name (`name`) and, for
// a reply, `replyToId`. Only the kinds in DOCUMENT_TYPES, by extension, up to 25 MB.
app.post(
  '/api/social/threads/:peerId/file',
  requireUser,
  express.raw({ type: () => true, limit: DOCUMENT_MAX_BYTES }),
  async (req, res) => {
    const db = loadDb()
    const peerId = req.params.peerId
    if (peerId === req.user.id) return res.status(400).json({ error: 'پیام به خودت ممکن نیست' })
    if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })

    const body = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : null
    // The name as shown, without folders or control characters.
    const name = String(req.query.name || '')
      .split(/[\\/]/)
      .pop()
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 120)
    const ext = (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || '').toLowerCase()
    const mime = DOCUMENT_TYPES[ext]
    if (!body || !name) return res.status(400).json({ error: 'فایل خالی است' })
    if (!mime) return res.status(400).json({ error: 'این نوع فایل را نمی‌شود فرستاد' })

    const conv = ensureConversation(db, req.user.id, peerId)
    const replyToId = typeof req.query.replyToId === 'string' ? req.query.replyToId : ''
    if (replyToId && !conv.messages.some((m) => m.id === replyToId)) {
      return res.status(400).json({ error: 'پیامی که به آن پاسخ می‌دهی پیدا نشد' })
    }
    if (!mayStore(req.user.id, body.length)) {
      return res.status(429).json({ error: 'امروز بیش از حد فایل فرستاده‌ای؛ فردا دوباره امتحان کن' })
    }
    let id
    try {
      id = await storeMedia(body, 'application/octet-stream')
    } catch (error) {
      console.error(`Storing a chat document failed: ${error.message}`)
      return res.status(500).json({ error: 'ذخیره فایل ممکن نشد' })
    }
    const { message } = pushChatMessage(db, req.user.id, peerId, {
      type: 'file',
      file: { id, name, ext, mime, size: body.length },
      ...(replyToId ? { replyToId } : {}),
    })
    markReadThrough(conv, req.user.id, message.createdAt)
    if (!(await stored(res, db))) return
    res.status(201).json({ message })
  },
)

// The file of a photo or video, only for the two people in its chat, and only while the message is on their
// side of it (not before a point where they deleted the chat for themselves).
app.get('/api/media/:id', requireUser, (req, res) => {
  const db = loadDb()
  const myId = req.user.id
  for (const conv of db.conversations || []) {
    if (!(conv.userIds || []).includes(myId)) continue
    const message = visibleMessages(conv, myId).find(
      (m) => m.media?.id === req.params.id || m.voice?.id === req.params.id || m.file?.id === req.params.id,
    )
    if (!message) continue
    const attachment = message.media || message.voice || message.file
    const file = mediaPath(attachment)
    if (!file) break
    res.set('Cache-Control', 'private, max-age=31536000, immutable')
    res.type(attachment.mime)
    if (message.file) {
      // A document is always a download, never shown by the browser as a page of this site.
      res.set('X-Content-Type-Options', 'nosniff')
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(message.file.name)}`)
    }
    return res.sendFile(file)
  }
  res.status(404).json({ error: 'فایل پیدا نشد' })
})

/** A member's own text message in the conversation with `peerId`, or the reason it cannot be changed. */
function ownTextMessage(db, req, { mediaToo = false } = {}) {
  const peerId = req.params.peerId
  if (!(db.users || []).some((u) => u.id === peerId)) return { status: 404, error: 'کاربر پیدا نشد' }
  const conv = ensureConversation(db, req.user.id, peerId)
  const message = conv.messages.find((m) => m.id === req.params.messageId)
  if (!message) return { status: 404, error: 'پیام پیدا نشد' }
  if (message.fromUserId !== req.user.id) return { status: 403, error: 'فقط پیام خودت را می‌توانی تغییر بدهی' }
  if (message.type !== 'text' && !(mediaToo && (message.type === 'media' || message.type === 'voice' || message.type === 'file'))) {
    return { status: 400, error: 'این پیام قابل تغییر نیست' }
  }
  return { conv, message }
}

app.patch('/api/social/threads/:peerId/messages/:messageId', requireUser, (req, res) => {
  const db = loadDb()
  const found = ownTextMessage(db, req)
  if (found.error) return res.status(found.status).json({ error: found.error })
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1000) : ''
  if (text.length < 1) return res.status(400).json({ error: 'متن پیام خالی است' })
  found.message.text = text
  found.message.editedAt = new Date().toISOString()
  saveDb(db)
  notifyConversation(found.conv, found.message)
  res.json({ message: found.message })
})

app.delete('/api/social/threads/:peerId/messages/:messageId', requireUser, (req, res) => {
  const db = loadDb()
  // A photo or video can be deleted (not edited); its file goes with it.
  const found = ownTextMessage(db, req, { mediaToo: true })
  if (found.error) return res.status(found.status).json({ error: found.error })
  // Removed for both people. Replies to it stay and show that the message they answered is gone.
  found.conv.messages = found.conv.messages.filter((m) => m.id !== found.message.id)
  saveDb(db)
  notifyConversation(found.conv, null, found.message.id)
  const fileId = found.message.media?.id || found.message.voice?.id || found.message.file?.id
  if (fileId) dropUnnamedMedia(db, [fileId])
  res.json({ ok: true })
})

// Reactions, as in Belavo: six of them, one per person per message. Setting a new one replaces the old; sending
// none removes it. Both people in the chat can react to any bubble or card in it (not to Doz games).
const REACTIONS = ['❤️', '👍', '👎', '😂', '😢', '🔥']
/** Keyboards add or drop the emoji variation selector; a reaction is matched without it. */
const bareEmoji = (text) => String(text || '').replace(/\uFE0F/g, '')

app.put('/api/social/threads/:peerId/messages/:messageId/reaction', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  const conv = ensureConversation(db, req.user.id, peerId)
  const message = conv.messages.find((m) => m.id === req.params.messageId)
  if (!message || message.type === 'game') return res.status(404).json({ error: 'پیام پیدا نشد' })

  const asked = req.body?.emoji
  const emoji = asked == null || asked === '' ? null : REACTIONS.find((r) => bareEmoji(r) === bareEmoji(asked))
  if (emoji === undefined) return res.status(400).json({ error: 'این واکنش پشتیبانی نمی‌شود' })
  // A reaction is the other person's answer to a message. Taking one off (emoji null) stays allowed, so a
  // reaction left on one's own message before this rule can still be removed.
  if (emoji && message.fromUserId === req.user.id) {
    return res.status(400).json({ error: 'نمی‌توانی به پیام خودت واکنش بدهی' })
  }

  // userId -> emoji. Kept on the message, so it travels with it to both people.
  const reactions = { ...(message.reactions || {}) }
  if (emoji) reactions[req.user.id] = emoji
  else delete reactions[req.user.id]
  if (Object.keys(reactions).length) message.reactions = reactions
  else delete message.reactions
  saveDb(db)
  notifyConversation(conv, message)
  res.json({ message })
})

app.post('/api/social/threads/:peerId/doz', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  if (peerId === req.user.id) {
    return res.status(400).json({ error: 'بازی با خودت ممکن نیست' })
  }
  const peerUser = (db.users || []).find((u) => u.id === peerId)
  if (!peerUser) return res.status(404).json({ error: 'کاربر پیدا نشد' })

  // A game can only be asked of someone who is online; the chat hides Doz otherwise, and this is the rule itself.
  if (!isOnline(peerId)) {
    return res.status(409).json({ error: 'طرف مقابل آنلاین نیست؛ وقتی آنلاین شد می‌توانی دعوتش کنی' })
  }

  const index = Number(req.body?.index)
  if (!Number.isInteger(index) || index < 0 || index > 8) {
    return res.status(400).json({ error: 'خانه اول را انتخاب کن' })
  }

  const conv = ensureConversation(db, req.user.id, peerId)
  // The page shows the conversation's latest game, so that is the one a first click continues. Picking the
  // oldest open game instead wrote the mark into a game the page never shows, and the cell emptied again.
  const lastGameMsg = (conv.messages || []).findLast((m) => m.type === 'game' && m.game && gameKind(m.game) === 'doz')
  const openMsg =
    lastGameMsg && (lastGameMsg.game.status === 'pending' || lastGameMsg.game.status === 'active')
      ? lastGameMsg
      : null

  // Reuse / repair stuck open games instead of blocking the first cell click
  if (openMsg?.game) {
    const g = openMsg.game
    const board = Array.isArray(g.board) ? g.board.slice(0, 9) : []
    while (board.length < 9) board.push(null)
    for (let i = 0; i < 9; i += 1) {
      if (board[i] !== 'X' && board[i] !== 'O') board[i] = null
    }
    g.board = board
    const filled = board.filter(Boolean).length
    if (g.status === 'pending' || filled === 0) {
      g.status = 'active'
      g.challengerId = req.user.id
      g.opponentId = peerId
      g.board = Array(9).fill(null)
      g.board[index] = 'X'
      g.turnUserId = peerId
      g.winner = null
      touchConversation(db, conv)
      saveDb(db)
      notifyConversation(conv, openMsg)
      botFollowUp(conv, openMsg)
      return res.status(200).json({ message: openMsg })
    }
    // Already in progress — return current game so client can sync
    return res.status(200).json({ message: openMsg })
  }

  const board = Array(9).fill(null)
  board[index] = 'X'
  const gameId = randomUUID()
  const { conv: gameConv, message } = pushChatMessage(db, req.user.id, peerId, {
    type: 'game',
    game: {
      id: gameId,
      status: 'active',
      challengerId: req.user.id,
      opponentId: peerId,
      board,
      turnUserId: peerId,
      winner: null,
    },
  })
  saveDb(db)
  botFollowUp(gameConv, message)
  res.status(201).json({ message })
})

app.post('/api/social/threads/:peerId/doz/:gameId/respond', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  const status = req.body?.status
  if (status !== 'accepted' && status !== 'declined') {
    return res.status(400).json({ error: 'وضعیت معتبر نیست' })
  }
  const conv = ensureConversation(db, req.user.id, peerId)
  const message = findDozMessage(conv, req.params.gameId)
  if (!message?.game || gameKind(message.game) !== 'doz') return res.status(404).json({ error: 'درخواست بازی پیدا نشد' })
  if (message.game.status !== 'pending') {
    return res.status(400).json({ error: 'این درخواست دیگر قابل پاسخ نیست' })
  }
  if (message.game.opponentId !== req.user.id) {
    return res.status(403).json({ error: 'فقط طرف مقابل می‌تواند پاسخ دهد' })
  }

  if (status === 'declined') {
    message.game.status = 'declined'
  } else {
    message.game.status = 'active'
    message.game.turnUserId = message.game.challengerId
    message.game.board = Array(9).fill(null)
    message.game.winner = null
  }
  touchConversation(db, conv)
  saveDb(db)
  notifyConversation(conv, message)
  res.json({ message })
})

app.post('/api/social/threads/:peerId/doz/:gameId/move', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  const index = Number(req.body?.index)
  if (!Number.isInteger(index) || index < 0 || index > 8) {
    return res.status(400).json({ error: 'خانه معتبر نیست' })
  }

  const conv = ensureConversation(db, req.user.id, peerId)
  const message = findDozMessage(conv, req.params.gameId)
  // Found by id alone, so a game of another kind (four in a row also has a board) is refused here.
  if (!message?.game || gameKind(message.game) !== 'doz') return res.status(404).json({ error: 'بازی پیدا نشد' })
  const game = message.game
  if (game.status !== 'active') {
    return res.status(400).json({ error: 'بازی فعال نیست' })
  }
  if (game.turnUserId !== req.user.id) {
    return res.status(400).json({ error: 'نوبت تو نیست' })
  }
  if (game.board[index]) {
    return res.status(400).json({ error: 'این خانه پر است' })
  }

  const mark = req.user.id === game.challengerId ? 'X' : 'O'
  game.board[index] = mark
  const winner = dozWinner(game.board)
  if (winner) {
    game.status = 'finished'
    game.winner = winner
    game.turnUserId = null
    // The winner's XP for the game (xp.js), once.
    creditGameWin(db, game, BOT_ID)
  } else {
    game.turnUserId =
      req.user.id === game.challengerId ? game.opponentId : game.challengerId
  }

  touchConversation(db, conv)
  saveDb(db)
  notifyConversation(conv, message)
  botFollowUp(conv, message)
  res.json({ message })
})

// Snakes and ladders. Starting a game: the starter rolls first. Like Doz it is only for someone who is online,
// and a game still running between the two is handed back instead of starting a second one.
app.post('/api/social/threads/:peerId/ladders', requireUser, (req, res) => {
  const db = loadDb()
  const peerId = req.params.peerId
  if (peerId === req.user.id) return res.status(400).json({ error: 'بازی با خودت ممکن نیست' })
  if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  if (!isOnline(peerId)) {
    return res.status(409).json({ error: 'طرف مقابل آنلاین نیست؛ وقتی آنلاین شد می‌توانی دعوتش کنی' })
  }
  const conv = ensureConversation(db, req.user.id, peerId)
  const running = (conv.messages || []).findLast((m) => m.type === 'game' && isLadders(m.game))
  if (running?.game.status === 'active') return res.status(200).json({ message: running })

  const { conv: gameConv, message } = pushChatMessage(db, req.user.id, peerId, {
    type: 'game',
    game: {
      id: randomUUID(),
      kind: 'ladders',
      status: 'active',
      challengerId: req.user.id,
      opponentId: peerId,
      // Square 0 is off the board: both pieces wait there for their first roll.
      positions: { [req.user.id]: 0, [peerId]: 0 },
      turnUserId: req.user.id,
      lastRoll: null,
      winner: null,
    },
  })
  saveDb(db)
  botFollowUp(gameConv, message)
  res.status(201).json({ message })
})

// One roll. The die is thrown here, never by the player's device. A roll that would pass the last square does
// not move; landing on a ladder's foot or a snake's head carries the piece; a six rolls again.
app.post('/api/social/threads/:peerId/ladders/:gameId/roll', requireUser, (req, res) => {
  const db = loadDb()
  const conv = ensureConversation(db, req.user.id, req.params.peerId)
  const message = findDozMessage(conv, req.params.gameId)
  const game = message?.game
  if (!isLadders(game)) return res.status(404).json({ error: 'بازی پیدا نشد' })
  if (game.status !== 'active') return res.status(400).json({ error: 'بازی فعال نیست' })
  if (game.turnUserId !== req.user.id) return res.status(400).json({ error: 'نوبت تو نیست' })

  rollLadders(game, req.user.id)
  // Reaching the last square ends it: the winner's XP (xp.js), once.
  creditGameWin(db, game, BOT_ID)
  touchConversation(db, conv)
  saveDb(db)
  notifyConversation(conv, message)
  botFollowUp(conv, message)
  res.json({ message })
})

/** One roll of the die for `userId` in snakes and ladders, applied to the game. */
function rollLadders(game, userId) {
  const value = randomInt(1, LADDERS_DIE_SIDES + 1)
  const from = game.positions[userId] || 0
  const landed = from + value > LADDERS_LAST_SQUARE ? from : from + value
  const to = LADDERS_JUMPS[landed] || landed
  game.positions[userId] = to
  game.lastRoll = {
    userId,
    value,
    from,
    landed,
    to,
    via: to > landed ? 'ladder' : to < landed ? 'snake' : null,
    at: new Date().toISOString(),
  }
  const other = userId === game.challengerId ? game.opponentId : game.challengerId
  if (to === LADDERS_LAST_SQUARE) {
    game.status = 'finished'
    game.winner = userId
    game.turnUserId = null
  } else {
    game.turnUserId = value === LADDERS_DIE_SIDES ? userId : other
  }
}

// —— The computer (bot.js): when a game against it is waiting for its move, it plays after a short pause, as
// a person would, and again while the move is still its own (a closed box, a six). ——
const BOT_THINK_MS = 900

function botFollowUp(conv, message) {
  const game = message?.game
  if (!game || (game.challengerId !== BOT_ID && game.opponentId !== BOT_ID)) return
  // Sumo and the tower battle are played live: the computer plays them in sumoLive.js and battleLive.js.
  if (gameKind(game) === 'sumo' || gameKind(game) === 'battle' || gameKind(game) === 'siege' || !awaitsMove(game, BOT_ID)) return
  // In football and billiards the other's shot is first played out on their phone, and in snakes and ladders the
  // last roll: the computer waits for it to end.
  const step = gameKind(game) === 'soccer' ? SOCCER_STEP : gameKind(game) === 'pool' ? POOL_STEP : 0
  const watching =
    gameKind(game) === 'ladders'
      ? laddersShowMs(game.lastRoll)
      : gameKind(game) === 'tanks'
        ? tanksShowMs(game.lastShot)
        : gameKind(game) === 'backgammon'
          ? backgammonShowMs(game)
          : (game.lastShot?.steps ?? 0) * step * 1000
  setTimeout(() => botPlay(conv.id, game.id), BOT_THINK_MS + watching)
}

/**
 * How long the app takes to play out a snakes-and-ladders roll (components/LaddersGame.tsx): the die tumbling, a
 * pause (longer for a six), a step for each square, a ladder or a snake, and a last pause.
 */
function laddersShowMs(roll) {
  if (!roll) return 0
  const steps = Math.max(0, roll.landed - roll.from)
  return 800 + 250 + (roll.value === 6 ? 250 : 0) + steps * 190 + (roll.via ? 250 + 750 : 0) + 250
}

/**
 * How long the app takes to play out a tank turn (components/TanksGame.tsx): the drive, the gun turning, the shell's
 * flight (its path, a point each thirtieth of a second), the burst, and the ground settling.
 */
function tanksShowMs(shot) {
  if (!shot) return 0
  return Math.abs(shot.x - shot.from) * 2500 + 500 + (shot.path?.length ?? 0) * (1000 / 30) + 1500
}

/**
 * How long the app takes to show what the computer waits on in backgammon (components/BackgammonGame.tsx): its own
 * dice landing (longer for the first throw of the game, both players' dice), or a throw of the member's that could
 * not be played (the dice, and "no move"). The member's moves were made on their own screen: nothing to wait for.
 */
function backgammonShowMs(game) {
  if (game.dice) return game.lastRoll?.opening ? 2200 : 1300
  const last = game.lastTurn
  return last && last.moves.length === 0 ? 1300 + 1200 : 0
}

function botPlay(convId, gameId) {
  const db = loadDb()
  const conv = (db.conversations || []).find((c) => c.id === convId)
  const message = conv && findDozMessage(conv, gameId)
  const game = message?.game
  // The game may have ended, or moved on, during the pause.
  if (!game || !awaitsMove(game, BOT_ID)) return
  const kind = gameKind(game)
  const human = game.challengerId === BOT_ID ? game.opponentId : game.challengerId
  // The level the member chose (bot.js), read now, so a change on the games page holds from the next move.
  const level = botLevel(userById(db, human)?.botLevel)
  if (kind === 'doz') {
    const mark = game.challengerId === BOT_ID ? 'X' : 'O'
    game.board[dozMove(game.board, mark, level)] = mark
    const winner = dozWinner(game.board)
    if (winner) {
      game.status = 'finished'
      game.winner = winner
      game.turnUserId = null
    } else {
      game.turnUserId = human
    }
  } else if (kind === 'ladders') {
    rollLadders(game, BOT_ID)
  } else {
    const move =
      kind === 'connect4'
        ? { column: connect4Move(game.board, BOT_ID, human, level) }
        : kind === 'rps'
          ? // Only the rounds already shown: the member's choice for this round stays hidden from the computer too.
            { choice: rpsMove(level, (game.rounds || []).map((r) => r.picks?.[human]).filter(Boolean)) }
          : kind === 'soccer'
            ? soccerMove(game, BOT_ID, level)
            : kind === 'pool'
              ? poolMove(game, BOT_ID, level)
              : kind === 'tanks'
                ? tanksMove(game, BOT_ID, level)
                : kind === 'backgammon'
                  ? backgammonMove(game, BOT_ID, level)
                  : kind === 'chess'
                    ? chessMove(game, BOT_ID, level)
                    : kind === 'checkers'
                      ? checkersMove(game, BOT_ID, level)
                      : { line: dotsMove(game.lines, level) }
    conv.hiddenPicks ??= {}
    const error = applyMove(game, BOT_ID, move, conv.hiddenPicks)
    if (error) {
      console.error(`Computer's move refused in ${kind}: ${error}`)
      return
    }
  }
  // Games against the computer give no XP; called all the same, so every way a game can end goes one way.
  creditGameWin(db, game, BOT_ID)
  touchConversation(db, conv)
  saveDb(db)
  notifyConversation(conv, message)
  botFollowUp(conv, message)
}

/** The computer's account: made once, always online, never signed into (no password, no contact). */
function ensureBot(db) {
  if ((db.users || []).some((u) => u.id === BOT_ID)) return false
  db.users = [
    ...(db.users || []),
    { id: BOT_ID, name: BOT_NAME, contact: null, bot: true, alwaysOnline: true, token: makeToken(), createdAt: new Date().toISOString() },
  ]
  return true
}

// Four in a row, rock-paper-scissors and dots and boxes (games.js). Starting one: like snakes and ladders, only
// with someone online, and a game of that kind still running between the two is handed back instead.
app.post('/api/social/threads/:peerId/games/:kind', requireUser, (req, res) => {
  const db = loadDb()
  const { peerId, kind } = req.params
  if (!NEW_GAME_KINDS.includes(kind)) return res.status(404).json({ error: 'بازی پیدا نشد' })
  if (peerId === req.user.id) return res.status(400).json({ error: 'بازی با خودت ممکن نیست' })
  if (!(db.users || []).some((u) => u.id === peerId)) return res.status(404).json({ error: 'کاربر پیدا نشد' })
  if (!isOnline(peerId)) {
    return res.status(409).json({ error: 'طرف مقابل آنلاین نیست؛ وقتی آنلاین شد می‌توانی دعوتش کنی' })
  }
  const conv = ensureConversation(db, req.user.id, peerId)
  const running = (conv.messages || []).findLast((m) => m.type === 'game' && gameKind(m.game) === kind)
  if (running?.game.status === 'active') return res.status(200).json({ message: running })
  const { conv: gameConv, message } = pushChatMessage(db, req.user.id, peerId, {
    type: 'game',
    game: newGame(kind, randomUUID(), req.user.id, peerId),
  })
  saveDb(db)
  botFollowUp(gameConv, message)
  res.status(201).json({ message })
})

// One move. Rock-paper-scissors choices wait on the conversation (`hiddenPicks`), never in the message both
// people receive, until both have chosen.
app.post('/api/social/threads/:peerId/games/:kind/:gameId/move', requireUser, (req, res) => {
  const db = loadDb()
  const conv = ensureConversation(db, req.user.id, req.params.peerId)
  const message = findDozMessage(conv, req.params.gameId)
  const game = message?.game
  if (!game || gameKind(game) !== req.params.kind || !NEW_GAME_KINDS.includes(req.params.kind)) {
    return res.status(404).json({ error: 'بازی پیدا نشد' })
  }
  if (req.user.id !== game.challengerId && req.user.id !== game.opponentId) return res.status(403).json({ error: 'بازی تو نیست' })
  conv.hiddenPicks ??= {}
  const error = applyMove(game, req.user.id, req.body, conv.hiddenPicks)
  if (error) return res.status(400).json({ error })
  // A move that ends the game (four in a row, the second round won, the last box): the winner's XP, once.
  creditGameWin(db, game, BOT_ID)
  touchConversation(db, conv)
  saveDb(db)
  notifyConversation(conv, message)
  botFollowUp(conv, message)
  res.json({ message })
})

// Sumo, played live over the socket (sumo.js, sumoLive.js, product owner 2026-11-25). The game is a chat message
// like the others; only each round's winner is saved, here, and the game won gives the winner's XP once.

/** The sumo game `gameId` with its chat, for one of its two players, while it is still being played. */
function findSumoGame(db, gameId, userId, kind = 'sumo') {
  for (const conv of db.conversations || []) {
    if (!(conv.userIds || []).includes(userId)) continue
    const message = findDozMessage(conv, gameId)
    if (!message) continue
    const game = message.game
    if (gameKind(game) !== kind || game.status !== 'active') return null
    if (userId !== game.challengerId && userId !== game.opponentId) return null
    return { conv, message, game }
  }
  return null
}

const sumoLive = createSumoLive({
  send: sendToUser,
  loadGame(gameId, userId) {
    const db = loadDb()
    const found = findSumoGame(db, gameId, userId)
    if (!found) return null
    const { game } = found
    const peerId = userId === game.challengerId ? game.opponentId : game.challengerId
    // Not with someone a block keeps apart (they could not have started it, but a block may have come since).
    if (blockBetween(db, userId, peerId)) return null
    const botId = [game.challengerId, game.opponentId].includes(BOT_ID) ? BOT_ID : null
    return {
      players: [game.challengerId, game.opponentId],
      score: { ...game.score },
      botId,
      // How hard the computer plays: the level its human opponent chose on the games page.
      botLevel: botId ? botLevel(userById(db, userId)?.botLevel) : undefined,
    }
  },
  onRoundOver(gameId, winner) {
    const db = loadDb()
    // Looked up from the winner's side (the computer's too: it is one of the chat's two).
    const found = findSumoGame(db, gameId, winner)
    if (!found) return null
    const { conv, message, game } = found
    recordSumoRound(game, winner)
    creditGameWin(db, game, BOT_ID)
    touchConversation(db, conv)
    saveDb(db)
    notifyConversation(conv, message)
    return { score: { ...game.score }, finished: game.status === 'finished', winner: game.winner }
  },
})

// The tower battle, played live over the socket the same way (battleLive.js, product owner 2026-11-25): the game is a
// chat message like any other; only that it has begun, and who won, are written to it.
const battleLive = createBattleLive({
  send: sendToUser,
  loadGame(gameId, userId) {
    const db = loadDb()
    const found = findSumoGame(db, gameId, userId, 'battle')
    if (!found) return null
    const { game } = found
    const peerId = userId === game.challengerId ? game.opponentId : game.challengerId
    if (blockBetween(db, userId, peerId)) return null
    const botId = [game.challengerId, game.opponentId].includes(BOT_ID) ? BOT_ID : null
    return {
      players: [game.challengerId, game.opponentId],
      botId,
      botLevel: botId ? botLevel(userById(db, userId)?.botLevel) : undefined,
    }
  },
  onBegin(gameId) {
    const db = loadDb()
    for (const conv of db.conversations || []) {
      const message = findDozMessage(conv, gameId)
      if (!message || gameKind(message.game) !== 'battle') continue
      message.game.begun = true
      saveDb(db)
      notifyConversation(conv, message)
      return
    }
  },
  onFinish(gameId, winner) {
    const db = loadDb()
    const found = findSumoGame(db, gameId, winner, 'battle')
    if (!found) return
    const { conv, message, game } = found
    game.status = 'finished'
    game.winner = winner
    creditGameWin(db, game, BOT_ID)
    touchConversation(db, conv)
    saveDb(db)
    notifyConversation(conv, message)
  },
})

// The slingshot battle (siegeLive.js, product owner 2026-11-29), live the same way, the field drawn for it kept
// with the game.
const siegeLive = createSiegeLive({
  send: sendToUser,
  loadGame(gameId, userId) {
    const db = loadDb()
    const found = findSumoGame(db, gameId, userId, 'siege')
    if (!found) return null
    const { game } = found
    const peerId = userId === game.challengerId ? game.opponentId : game.challengerId
    if (blockBetween(db, userId, peerId)) return null
    const botId = [game.challengerId, game.opponentId].includes(BOT_ID) ? BOT_ID : null
    return {
      players: [game.challengerId, game.opponentId],
      botId,
      botLevel: botId ? botLevel(userById(db, userId)?.botLevel) : undefined,
      field: game.field,
    }
  },
  onBegin(gameId) {
    const db = loadDb()
    for (const conv of db.conversations || []) {
      const message = findDozMessage(conv, gameId)
      if (!message || gameKind(message.game) !== 'siege') continue
      message.game.begun = true
      saveDb(db)
      notifyConversation(conv, message)
      return
    }
  },
  onFinish(gameId, winner) {
    const db = loadDb()
    const found = findSumoGame(db, gameId, winner, 'siege')
    if (!found) return
    const { conv, message, game } = found
    game.status = 'finished'
    game.winner = winner
    creditGameWin(db, game, BOT_ID)
    touchConversation(db, conv)
    saveDb(db)
    notifyConversation(conv, message)
  },
})

// The built web app (`npm run build` → web/dist), served by this same server so the whole platform runs on one
// port with one command. Any address that is not the API or the socket gets the app, which routes itself in the
// browser. Without a build (development, where Vite serves the app) this block does nothing.
const WEB_DIST = path.join(__dirname, '..', 'web', 'dist')
if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  // The page itself (index.html) and version.json are never kept by the browser: a reload after a release must
  // get the new ones. The files under assets/ have their content's hash in their name, so they can be kept for
  // good: a new release names new files.
  const noCache = (res) => res.set('Cache-Control', 'no-cache')
  app.use(
    express.static(WEB_DIST, {
      setHeaders(res, file) {
        const name = path.basename(file)
        if (name === 'index.html' || name === 'version.json') noCache(res)
        else if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable')
      },
    }),
  )
  app.get(/^\/(?!api\/|ws$).*/, (req, res) => {
    noCache(res)
    res.sendFile(path.join(WEB_DIST, 'index.html'))
  })
}

async function start() {
  setUpMail()
  setUpSms()
  // The staff's own email and text-message texts live in settings (admin panel › ایمیل‌ها).
  useTemplates(() => loadDb().settings?.emailTemplates || {})
  useSmsTexts(() => loadDb().settings?.smsTemplates || {})
  const info = await initDb(defaultMenu)
  const db = loadDb()
  if (!Array.isArray(db.staff) || db.staff.length === 0) {
    db.staff = buildDefaultStaff()
  }
  const dirty = ensureDbShape(db)
  const defaultedPayments = backfillMissingPaymentTypes(db.orders)
  // Staff accounts per person (2026-11-22): an owner account with the old admin password, the rest wait.
  if (migrateStaff(db, ADMIN_PASSWORD)) {
    console.log('Staff: owner account ready (username "owner", the admin password); other accounts need a new password')
    await saveDb(db)
  }
  // The first start with a store: sample stock and a recipe for each printed-menu item (inventory.js).
  const seeded = seedInventory(db)
  if (seeded) console.log(`Inventory: filled with sample data (${db.ingredients.length} ingredients)`)
  // The computer to play against (bot.js): its account, made once.
  const botMade = ensureBot(db)
  if (botMade) console.log('Games: the computer player is ready')
  // Every member's XP, once (xp.js): the imported club members' own, everyone else 0.
  const xpGiven = ensureXp(db)
  if (xpGiven) console.log(`XP: ${xpGiven} member(s) got their points`)
  // Every member's own invite code, once (xp.js): imported club members keep theirs.
  const codesGiven = ensureInviteCodes(db)
  if (codesGiven) console.log(`Invites: ${codesGiven} member(s) got an invite code`)
  // Chats left behind by accounts deleted before deleting an account took its chats with it (2026-11-23): a
  // conversation whose other person no longer exists goes, for the one left too. Their files go with the media
  // sweep below, which removes files nothing names any more.
  const userIds = new Set((db.users || []).map((u) => u.id))
  const orphans = (db.conversations || []).filter((c) => (c.userIds || []).some((id) => !userIds.has(id)))
  if (orphans.length) {
    db.conversations = db.conversations.filter((c) => !orphans.includes(c))
    console.log(`Chats: removed ${orphans.length} left by deleted accounts`)
  }
  // The printed menu's drawn pictures, once (menuPhotos.js).
  const photos = await seedMenuPhotos(db, defaultMenu)
  if (photos) console.log(`Menu: ${photos} item(s) got their sample photo`)
  if (dirty || defaultedPayments || seeded || photos || orphans.length || botMade || xpGiven || codesGiven || info.imported) {
    await saveDb(db)
  }
  await flushDb()
  if (defaultedPayments) console.log(`Orders: defaulted ${defaultedPayments} missing payment methods to POS`)
  const swept = sweepMedia(db)
  if (swept) console.log(`Media: removed ${swept} file(s) no message uses`)
  const server = app.listen(PORT, process.env.PLANB_HOST || undefined, () => {
    console.log(`Plan B API → http://localhost:${PORT}`)
    console.log(
      `Postgres (${info.remote ? 'remote server' : 'PGlite'}) ready · users=${loadDb().users.length} · imported=${Boolean(info.imported)}`,
    )
  })
  publishAlwaysOnline(loadDb())
  // Games against the computer that were waiting for its move when the server stopped: it plays them now.
  for (const conv of loadDb().conversations || []) {
    if ((conv.userIds || []).includes(BOT_ID)) for (const m of latestGames(conv.messages || [])) botFollowUp(conv, m)
  }
  attachRealtime(server, (token) => findUserByToken(loadDb(), token), {
    // "Typing" does not pass between two members kept apart by a block.
    mayTalk: (fromId, toId) => !blockBetween(loadDb(), fromId, toId),
    onFrames: {
      sumo: (userId, frame) => sumoLive.handleFrame(userId, frame),
      battle: (userId, frame) => battleLive.handleFrame(userId, frame),
      siege: (userId, frame) => siegeLive.handleFrame(userId, frame),
    },
    findStaffByToken: (token) => staffByToken(loadDb(), token),
    staffCan: (staff, permission) => can(staff, permission),
    onLastSeen: (userId, at) => {
      const db = loadDb()
      const user = (db.users || []).find((u) => u.id === userId)
      if (!user) return // signed out by deleting the account
      user.lastSeenAt = at
      saveDb(db)
    },
  })

  // Exiting while Postgres is mid-write left a store that would not open again, so the process only exits once
  // the last write is on disk and Postgres has shut down; a second signal while that runs is ignored.
  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`\n${signal}: closing Postgres…`)
    server.close()
    server.closeAllConnections()
    try {
      await closeDb()
      console.log('Postgres closed cleanly')
    } catch (err) {
      console.error(err)
    }
    process.exit(0)
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

start().catch((err) => {
  console.error('Failed to start API:', err)
  process.exit(1)
})
