/**
 * Social Club text messages, through an Iranian SMS service (Kavenegar; https://kavenegar.com/rest.html): the
 * code that confirms a phone number at sign-up, and short notices of the same events the emails cover (mail.js).
 *
 * The key is never kept in the repository. planb.env on the server holds it:
 *   SMS_API_KEY          the service's API key (without it nothing is sent, and sign-up by phone works as before)
 *   SMS_SENDER           the sending line for notices (optional; the service's default line otherwise)
 *   SMS_VERIFY_TEMPLATE  the approved template for codes, whose one token is the code (default "planbverify")
 *   SMS_API_BASE         another address for the service's API, for testing against a stand-in (optional)
 * Codes go through the service's verify ("lookup") route, which reaches numbers that block advertising and
 * needs a template approved in the service's panel first. Notices go as ordinary messages.
 */

let api = 'https://api.kavenegar.com/v1'
const TIMEOUT_MS = 15_000

let key = ''
let sender = ''
let verifyTemplate = 'planbverify'

/** Reads planb.env once at start; says in the log whether text messages are on. */
export function setUpSms(env = process.env) {
  key = String(env.SMS_API_KEY || '').trim()
  sender = String(env.SMS_SENDER || '').trim()
  verifyTemplate = String(env.SMS_VERIFY_TEMPLATE || '').trim() || 'planbverify'
  api = String(env.SMS_API_BASE || '').trim() || 'https://api.kavenegar.com/v1'
  console.log(key ? `SMS: on (Kavenegar${sender ? `, line ${sender}` : ''})` : 'SMS: off (SMS_API_KEY is not set)')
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
  if (digits.startsWith('+98')) digits = `0${digits.slice(3)}`
  else if (/^98\d{10}$/.test(digits)) digits = `0${digits.slice(2)}`
  else if (/^9\d{9}$/.test(digits)) digits = `0${digits}`
  return /^09\d{9}$/.test(digits) ? digits : null
}

async function call(route, params) {
  const url = `${api}/${encodeURIComponent(key)}/${route}?${new URLSearchParams(params)}`
  const response = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) })
  const body = await response.json().catch(() => null)
  const status = body?.return?.status
  if (status !== 200) {
    // The service's own message, without the key (it is part of the address, never of the answer).
    throw new Error(`SMS service answered ${status ?? response.status}: ${body?.return?.message || 'no answer'}`)
  }
}

/** Sends a sign-up code to `mobile` (09xxxxxxxxx) with the approved template. Throws when it did not go. */
export async function sendCodeSms(mobile, code) {
  if (!key) throw new Error('SMS is not set up')
  await call('verify/lookup.json', { receptor: mobile, token: code, template: verifyTemplate })
}

/** Sends a notice. Runs in the background: a failure is logged, never thrown at the caller. */
export function sendNoticeSms(mobile, message) {
  if (!key || !mobile || !message) return
  const params = { receptor: mobile, message }
  if (sender) params.sender = sender
  call('sms/send.json', params).catch((error) => console.error(`SMS notice failed: ${error.message}`))
}
