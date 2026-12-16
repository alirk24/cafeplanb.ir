import { clubBrand, notifyByEmail, render } from './mail.js'
import { mobileOf, sendNoticeSms } from './sms.js'

/**
 * Telling a member that something happened: by email when they signed up with an email address (mail.js), by
 * text message when they signed up with a mobile number (sms.js), each only while they have not turned it off.
 *
 * The text messages are the product owner's short (push) texts from the same brief, 2026-11-20, after the club's
 * name. The staff can change them in the admin panel, beside the emails.
 */
export const DEFAULT_SMS_TEXTS = {
  projectInvite: 'پلن بی کلاب: {{fromName}} تو را به پروژه «{{projectTitle}}» دعوت کرده.',
  collabRequest: 'پلن بی کلاب: {{fromName}} برای همکاری با تو درخواست فرستاده.',
  collabAccepted: 'پلن بی کلاب: {{fromName}} درخواست همکاری‌ات را پذیرفت.',
  joinAccepted: 'پلن بی کلاب: درخواستت برای «{{projectTitle}}» قبول شد.',
  similarSkills: 'پلن بی کلاب: چند نفر با مهارت نزدیک به تو در پلن بی کلاب هستند.',
}

/** Where the staff's own texts come from (the settings record); none until the server sets it. */
let readOverrides = () => ({})

export function useSmsTexts(read) {
  readOverrides = read
}

/** The text a message of `kind` is sent with: the staff's, where they wrote one, else the original. */
export function smsTextFor(kind) {
  const own = readOverrides()?.[kind]
  return typeof own === 'string' && own.trim() ? clubBrand(own) : DEFAULT_SMS_TEXTS[kind] || ''
}

/** Whether a member gets text messages: they signed up with a mobile number and have not turned them off. */
export function smsMobileOf(user) {
  if (!user || user.smsNotifications === false) return null
  return mobileOf(user.contact)
}

/** Tells `user` about `kind`, filled with `values` (their own name is added), by whichever way reaches them. */
export function notifyMember(user, kind, values) {
  if (!user) return
  notifyByEmail(user, kind, values)
  const mobile = smsMobileOf(user)
  if (mobile) sendNoticeSms(mobile, render(smsTextFor(kind), { toName: user.name, ...values }))
}
