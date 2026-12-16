import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mobileOf, sendCodeSms, sendNoticeSms, setUpSms, smsAuthEnabled, smsEnabled } from '../server/sms.js'

test('Iranian mobile numbers normalize across keyboards and country prefixes', () => {
  for (const v of ['۰۹۱۲۳۴۵۶۷۸۹', '٠٩١٢٣٤٥٦٧٨٩', '9123456789', '+98 (912) 345-6789', '989123456789', '00989123456789']) {
    assert.equal(mobileOf(v), '09123456789')
  }
  for (const v of ['user@example.com', '02112345678', '', '0912', '+441234567890']) {
    assert.equal(mobileOf(v), null)
  }
})

test('an authentication-only key sends just the approved lookup template and no notices', async (t) => {
  setUpSms({ SMS_AUTH_API_KEY: 'testOnly', SMS_VERIFY_TEMPLATE: 'planbregister' })
  assert.equal(smsAuthEnabled(), true)
  assert.equal(smsEnabled(), false)
  const send = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.kavenegar.com/v1/testOnly/verify/lookup.json')
    assert.equal(opts.method, 'POST')
    assert.equal(opts.redirect, 'error')
    assert.deepEqual(Object.fromEntries(opts.body), {
      receptor: '09123456789', token: '01234', template: 'planbregister',
    })
    return Response.json({ return: { status: 200 } })
  })
  sendNoticeSms('09123456789', 'notice')
  await sendCodeSms('09123456789', '01234')
  assert.equal(send.mock.callCount(), 1)
})

test('delivery fails closed and does not include secrets or provider text in errors', async (t) => {
  setUpSms({})
  await assert.rejects(sendCodeSms('09123456789', '01234'), /unavailable/)
  setUpSms({ SMS_API_KEY: 'legacy' })
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ return: { status: 424, message: 'private details' } }),
  )
  await assert.rejects(sendCodeSms('09123456789', '01234'), { message: 'SMS service answered 424' })
  send.mock.mockImplementation(async () => { throw new Error('private URL') })
  await assert.rejects(sendCodeSms('09123456789', '01234'), { message: 'SMS service unavailable' })
})
