import nodemailer from 'nodemailer'

/**
 * Social Club emails, sent from the club's Gmail account (bplansocialclub@gmail.com) when something happens to a
 * member: an invite to a project, a collaboration request, a request accepted, a join request accepted, and
 * others with the same skill. The texts are the product owner's (2026-11-20); the staff can change them in the
 * admin panel.
 *
 * Gmail needs an app password, never kept in the repository: SMTP_USER and SMTP_PASS come from planb.env on the
 * server (SMTP_HOST, SMTP_PORT and MAIL_FROM are optional). Without them nothing is sent, and the server says so
 * once at start; sending never holds up or fails the request that caused it.
 *
 * Push notifications have their own texts in the same brief, but a browser only allows push on an HTTPS site and
 * the café's server is plain HTTP for now, so only email is sent.
 */

/** The product owner's texts. The staff can replace any of them in the admin panel (see useTemplates). */
export const DEFAULT_TEMPLATES = {
  projectInvite: {
    subject: 'دعوت به پروژه «{{projectTitle}}» در پلن بی کلاب',
    text: `سلام {{toName}}،
{{fromName}} تو را برای همکاری در پروژه «{{projectTitle}}» دعوت کرده.
اگر آماده‌ای، از پلن بی کلاب وارد شو و دعوت را ببین.`,
  },
  collabRequest: {
    subject: 'یک درخواست همکاری جدید داری',
    text: `سلام {{toName}}،
{{fromName}} درخواست همکاری برایت فرستاده{{#skill}} · {{skill}}{{/skill}}.
پیامش را در پلن بی کلاب بخوان و پاسخ بده.`,
  },
  collabAccepted: {
    subject: 'درخواست همکاری‌ات پذیرفته شد',
    text: `سلام {{toName}}،
خبر خوب: {{fromName}} درخواست همکاری‌ات را قبول کرد.
حالا می‌توانید از طریق پلن بی کلاب هماهنگی را شروع کنید.`,
  },
  joinAccepted: {
    subject: 'به پروژه «{{projectTitle}}» اضافه شدی',
    text: `سلام {{toName}}،
درخواستت برای پیوستن به پروژه «{{projectTitle}}» پذیرفته شد.
از پلن بی کلاب وارد شو و جزئیات همکاری را ببین.`,
  },
  similarSkills: {
    subject: 'افرادی با مهارت‌های مشابه تو',
    text: `سلام {{toName}}،
چند نفر با مهارت نزدیک به «{{skill}}» در پلن بی کلاب فعال‌اند.
اگر دوست داشتی، پروفایل‌شان را ببین و برای همکاری پیام بفرست.`,
  },
}

/** What each email is for, its placeholders, and sample values for a test email, for the admin panel. */
export const TEMPLATE_INFO = {
  projectInvite: {
    label: 'دعوت به پروژه',
    placeholders: ['toName', 'fromName', 'projectTitle'],
    sample: { toName: 'بهار', fromName: 'علی', projectTitle: 'اپ کافه' },
  },
  collabRequest: {
    label: 'درخواست همکاری',
    placeholders: ['toName', 'fromName', 'skill'],
    sample: { toName: 'بهار', fromName: 'علی', skill: 'برنامه‌نویسی' },
  },
  collabAccepted: {
    label: 'قبول درخواست همکاری',
    placeholders: ['toName', 'fromName'],
    sample: { toName: 'علی', fromName: 'بهار' },
  },
  joinAccepted: {
    label: 'قبول درخواست پیوستن به پروژه',
    placeholders: ['toName', 'projectTitle'],
    sample: { toName: 'بهار', projectTitle: 'اپ کافه' },
  },
  similarSkills: {
    label: 'مهارت‌های مشابه',
    placeholders: ['toName', 'skill'],
    sample: { toName: 'بهار', skill: 'برنامه‌نویسی' },
  },
}

/** Where the staff's own texts come from (the settings record); none until the server sets it. */
let readOverrides = () => ({})

/** Tells this module how to read the staff's texts: `{ kind: { subject, text } }`, any of them missing. */
export function useTemplates(read) {
  readOverrides = read
}

// Staff may have saved a copy of an older template. Update only the brand, before inserting user content.
export function clubBrand(text) {
  return text.replace(/(?:سوشال|پلن[ \u200c]+B)[ \u200c]+[کك]لاب|[کك]لاب[ \u200c]+ب[یي][ \u200c]*پلن/gi, 'پلن بی کلاب')
}

/** The text an email of `kind` is sent with: the staff's, where they wrote one, else the original. */
export function templateFor(kind) {
  const base = DEFAULT_TEMPLATES[kind]
  if (!base) return null
  const own = readOverrides()?.[kind] || {}
  return {
    subject: typeof own.subject === 'string' && own.subject.trim() ? clubBrand(own.subject) : base.subject,
    text: typeof own.text === 'string' && own.text.trim() ? clubBrand(own.text) : base.text,
  }
}

/** Whether email is set up (planb.env has the Gmail account). */
export function mailEnabled() {
  return transport !== null
}

/** Under every email: why it came, and how to stop them. */
const FOOTER = `

—
پلن بی کلاب · کافه پلن بی
این ایمیل را چون عضو پلن بی کلاب هستی گرفتی. اگر نمی‌خواهی، در پلن بی کلاب از ویرایش پروفایل «ایمیل‌های پلن بی کلاب» را خاموش کن.`

/**
 * Fills `{{name}}` with the value, and keeps `{{#name}}…{{/name}}` only when the value is there. Values are one
 * line each (a line break in a name could not start a new paragraph of the email).
 */
export function render(template, values) {
  const value = (key) => String(values[key] ?? '').replace(/[\r\n]+/g, ' ').trim()
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, key, inner) => (value(key) ? inner : ''))
    .replace(/\{\{(\w+)\}\}/g, (_, key) => value(key))
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Whether a member gets these emails: every member who signed up with an email address. There is no switch to
 * turn them off (product owner, 2026-11-24); a setting saved before then is no longer read. */
export function emailOf(user) {
  if (!user) return null
  const contact = String(user.contact || '').trim()
  return EMAIL.test(contact) ? contact : null
}

let transport = null
let from = ''

/** Sets up sending from planb.env, once at start; tells the log whether email is on. */
export function setUpMail(env = process.env) {
  if (!env.SMTP_USER || !env.SMTP_PASS) {
    console.log('Email: off (SMTP_USER and SMTP_PASS are not set)')
    return
  }
  const port = Number(env.SMTP_PORT) || 465
  transport = nodemailer.createTransport({
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  })
  from = env.MAIL_FROM ? clubBrand(env.MAIL_FROM) : `"پلن بی کلاب" <${env.SMTP_USER}>`
  console.log(`Email: on, from ${env.SMTP_USER}`)
}

/**
 * Emails `user` the message `kind` with `values` (toName is the member's own name), when email is set up and the
 * member gets emails. It runs in the background: a failure is logged, never thrown at the caller.
 */
export function notifyByEmail(user, kind, values) {
  const to = emailOf(user)
  const template = templateFor(kind)
  if (!transport || !to || !template) return
  send(to, template, { toName: user.name, ...values }).catch((error) =>
    console.error(`Email "${kind}" to a member failed: ${error.message}`),
  )
}

/**
 * The email of `kind` with its sample values, to `to`, for the staff to see how it reads. Unlike a member's
 * email this waits for the answer, so the panel can say whether it went.
 */
export async function sendTestEmail(kind, to) {
  const template = templateFor(kind)
  if (!transport) throw new Error('ایمیل روی سرور تنظیم نشده است')
  if (!template) throw new Error('این ایمیل وجود ندارد')
  if (!EMAIL.test(String(to || '').trim())) throw new Error('نشانی ایمیل معتبر نیست')
  await send(String(to).trim(), template, TEMPLATE_INFO[kind].sample)
}

function send(to, template, values) {
  return transport.sendMail({
    from,
    to,
    subject: render(template.subject, values),
    text: render(template.text, values) + FOOTER,
  })
}

/** The code that confirms an email address at sign-up. Waits for the answer, so sign-up can say if it failed. */
export async function sendCodeEmail(to, code, purpose = 'register') {
  if (!transport) throw new Error('Email is not set up')
  const action = purpose === 'reset' ? 'بازیابی رمز عبور' : 'ثبت‌نام'
  await transport.sendMail({
    from,
    to: { address: to, name: '' },
    subject: `کد تایید پلن بی کلاب: ${code}`,
    text: `سلام،
کد تأیید ${action} در پلن بی کلاب: ${code}
این کد تا ۲ دقیقه معتبر است. اگر درخواست نداده‌ای، این ایمیل را نادیده بگیر.

—
پلن بی کلاب · کافه پلن بی`,
  })
}
