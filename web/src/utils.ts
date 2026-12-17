import type { PaymentType } from './types'

export const PAYMENT_LABEL: Record<PaymentType, string> = {
  pos: 'کارت‌خوان',
  cash: 'نقدی',
  card: 'کارت به کارت',
  unpaid: 'پرداخت‌نشده',
}

export function formatPrice(n: number) {
  return new Intl.NumberFormat('fa-IR').format(n) + ' تومان'
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('fa-IR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

/** How many days back (before today) a chat day separator still says the weekday instead of the date. */
const WEEKDAY_WINDOW_DAYS = 6

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function isSameDay(a: string, b: string) {
  return startOfDay(new Date(a)) === startOfDay(new Date(b))
}

/**
 * The line between two days in a chat, the way Belavo's chat does it: "امروز", "دیروز", the weekday within the
 * last week, otherwise the date (with the year only when it is not this year).
 */
export function formatDaySeparator(iso: string, now = new Date()) {
  const date = new Date(iso)
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / (24 * 60 * 60 * 1000))
  if (daysAgo === 0) return 'امروز'
  if (daysAgo === 1) return 'دیروز'
  if (daysAgo > 1 && daysAgo <= WEEKDAY_WINDOW_DAYS) {
    return date.toLocaleDateString('fa-IR-u-ca-persian', { weekday: 'long' })
  }
  const year = (d: Date) => d.toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric' })
  return date.toLocaleDateString('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'long',
    ...(year(date) === year(now) ? {} : { year: 'numeric' }),
  })
}

/**
 * The time on a chat list row, the way Belavo's list shows it: "الان" under a minute, minutes within the hour,
 * hours earlier today, the weekday within the last week, otherwise the day and month.
 */
export function formatListTime(iso: string, now = new Date()) {
  const date = new Date(iso)
  const elapsed = now.getTime() - date.getTime()
  const count = (n: number) => Math.floor(n).toLocaleString('fa-IR')
  if (elapsed < 60_000) return 'الان'
  if (elapsed < 60 * 60_000) return `${count(elapsed / 60_000)} دقیقه`
  if (isSameDay(iso, now.toISOString())) return `${count(elapsed / (60 * 60_000))} ساعت`
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / (24 * 60 * 60 * 1000))
  if (daysAgo <= WEEKDAY_WINDOW_DAYS) return date.toLocaleDateString('fa-IR-u-ca-persian', { weekday: 'long' })
  return date.toLocaleDateString('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' })
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** Past this, a last visit or sign-in is no longer given as a date. */
const LAST_SEEN_DATE_MS = 30 * DAY_MS

/**
 * How long ago something was, as members are shown it: "لحظاتی پیش", "۵ دقیقه پیش", "۳ ساعت پیش", then only the
 * day and month ("۳۰ مهر") up to a month, and "خیلی وقت پیش" after that (product owner, 2026-11-20).
 */
export function formatAgo(iso: string, now = Date.now()) {
  const ago = now - new Date(iso).getTime()
  const count = (n: number) => Math.floor(n).toLocaleString('fa-IR')
  if (ago < MINUTE_MS) return 'لحظاتی پیش'
  if (ago < HOUR_MS) return `${count(ago / MINUTE_MS)} دقیقه پیش`
  if (ago < DAY_MS) return `${count(ago / HOUR_MS)} ساعت پیش`
  if (ago < LAST_SEEN_DATE_MS) {
    return new Date(iso).toLocaleDateString('fa-IR-u-ca-persian', { day: 'numeric', month: 'long' })
  }
  return 'خیلی وقت پیش'
}

/** "آخرین بازدید ۵ دقیقه پیش": how long ago a member was last online. */
export function formatLastSeen(iso: string, now = Date.now()) {
  return `آخرین بازدید ${formatAgo(iso, now)}`
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('fa-IR-u-ca-persian', {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

export function getSeatFromUrl() {
  const params = new URLSearchParams(window.location.search)
  const seat = Number(params.get('seat'))
  return Number.isFinite(seat) && seat > 0 ? seat : null
}

export function seatUrl(seat: number, origin = window.location.origin) {
  return `${origin}/?seat=${seat}`
}

export const STATUS_LABEL: Record<string, string> = {
  new: 'جدید',
  preparing: 'در حال آماده‌سازی',
  ready: 'آماده',
  done: 'تحویل‌شده',
  cancelled: 'لغو',
}

export function isPhoneContact(contact: string) {
  const digits = contact.replace(/[\s\-()]/g, '')
  return /^0?9\d{9}$/.test(digits) || /^\+?\d{10,15}$/.test(digits)
}

export function buildSkillInviteMessage(name: string, skillName: string, fromName?: string) {
  const who = fromName?.trim() || 'یکی از اعضای پلن بی'
  return (
    `سلام ${name}، من ${who} هستم از کافه پلن بی. ` +
    `مهارت «${skillName}»ت رو دیدم و دوست دارم باهات همکاری کنم. ` +
    `اگر اوکی هستی جواب بده.`
  )
}

/** متن آماده دعوت برای دسته‌های خالی */
export function buildEmptySkillInviteMessage(skillName: string, fromName?: string) {
  const who = fromName?.trim() || 'یکی از اعضای پلن بی'
  const skill = skillName && skillName !== 'همه' ? skillName : 'مهارت'
  return (
    `سلام، من ${who} هستم از کافه پلن بی. ` +
    `تو جامعه مهارت‌ها هنوز کسی با مهارت «${skill}» نداریم. ` +
    `اگر این مهارت رو داری بیا پروفایلت رو ثبت کن تا با هم آشنا بشیم.`
  )
}

/** لینک آماده برای باز کردن پیام‌رسان/ایمیل با متن دعوت */
export function buildInviteMessagingUrl(contact: string, message: string) {
  const trimmed = (contact || '').trim()
  const body = encodeURIComponent(message)

  if (trimmed.includes('@')) {
    const subject = encodeURIComponent('دعوت به همکاری — Plan B')
    return `mailto:${trimmed}?subject=${subject}&body=${body}`
  }

  if (trimmed && isPhoneContact(trimmed)) {
    let digits = trimmed.replace(/[\s\-()]/g, '')
    if (digits.startsWith('09')) digits = `98${digits.slice(1)}`
    else if (digits.startsWith('+')) digits = digits.slice(1)
    else if (digits.startsWith('9') && digits.length === 10) digits = `98${digits}`
    return `sms:${digits}?&body=${body}`
  }

  // بدون مخاطب مشخص: اپ پیامک را با متن آماده باز می‌کند
  return `sms:?&body=${body}`
}
