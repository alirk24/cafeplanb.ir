/**
 * Social Club text messages, through an Iranian SMS service (Kavenegar; https://kavenegar.com/rest.html): the
 * code that confirms a phone number at sign-up or login, and short notices of the same events the emails cover (mail.js).
 *
 * The key is never kept in the repository. planb.env on the server holds it:
 *   SMS_AUTH_API_KEY     verification only, without enabling unrelated notifications
 *   SMS_API_KEY          legacy key for notifications and, unless overridden, verification
 *   SMS_SENDER           the sending line for notices (optional; the service's default line otherwise)
 *   SMS_VERIFY_TEMPLATE  the approved template for codes, whose one token is the code (default "planbverify")
 *   SMS_API_BASE         another address for the service's API, for testing against a stand-in (optional)
 * Codes go through the service's verify ("lookup") route, which reaches numbers that block advertising and
 * needs a template approved in the service's panel first. Notices go as ordinary messages.
 */

let api = 'https://api.kavenegar.com/v1'
const TIMEOUT_MS = 15_000

let key = ''
let authKey = ''
let sender = ''
let verifyTemplate = 'planbverify'

/** Reads planb.env once at start; says in the log whether text messages are on. */
export function setUpSms(env = process.env) {
  key = String(env.SMS_API_KEY || '').trim()
  authKey = String(env.SMS_AUTH_API_KEY || '').trim() || key
  sender = String(env.SMS_SENDER || '').trim()
  verifyTemplate = String(env.SMS_VERIFY_TEMPLATE || '').trim() || 'planbverify'
  api = String(env.SMS_API_BASE || '').trim() || 'https://api.kavenegar.com/v1'
  console.log(authKey ? 'SMS verification: on' : 'SMS verification: off')
  console.log(key ? `SMS: on (Kavenegar${sender ? `, line ${sender}` : ''})` : 'SMS notices: off')
}

export function smsAuthEnabled() {
  return Boolean(authKey)
}

export function smsEnabled() {
  return Boolean(key)
}

/**
 * A member's phone number as the service takes it (09xxxxxxxxx), or null when the contact is not an Iranian
 * mobile number. +98 and 98 in front become 0; spaces, dashes and brackets are dropped.
 */
export function mobileOf(contact) {
  let digits = String(contact || '').replace(/[\s\-()]/g, '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  if (/^00989\d{9}$/.test(digits)) digits = digits.slice(2)
  if (digits.startsWith('+98')) digits = `0${digits.slice(3)}`
  else if (/^98\d{10}$/.test(digits)) digits = `0${digits.slice(2)}`
  else if (/^9\d{9}$/.test(digits)) digits = `0${digits}`
  return /^09\d{9}$/.test(digits) ? digits : null
}

async function call(route, params, apiKey = key) {
  // The provider requires the key in the path. Avoid logging the URL, OTP, or response text.
  const url = api + '/' + encodeURIComponent(apiKey) + '/' + route
  const response = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams(params),
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => { throw new Error('SMS service unavailable') })
  const body = await response.json().catch(() => null)
  const status = Number(body?.return?.status)
  if (!response.ok || status !== 200) throw new Error('SMS service answered ' + (status || response.status))
}

export async function sendCodeSms(mobile, code) {
  if (!authKey || !mobile) throw new Error('SMS verification unavailable')
  await call('verify/lookup.json', { receptor: mobile, token: code, template: verifyTemplate }, authKey)
}

/** Sends a notice. Runs in the background: a failure is logged, never thrown at the caller. */
export function sendNoticeSms(mobile, message) {
  if (!key || !mobile || !message) return
  const params = { receptor: mobile, message }
  if (sender) params.sender = sender
  call('sms/send.json', params).catch((error) => console.error(`SMS notice failed: ${error.message}`))
}
