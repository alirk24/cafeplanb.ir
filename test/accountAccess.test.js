import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'

// Intercept delivery inside the isolated child only. No test codes or overrides in the real server.
const boot = `
  require('nodemailer').createTransport = () => ({
    sendMail: async msg => process.send({ to: msg.to.address, code: msg.subject.slice(-5) })
  })
  global.fetch = async (url, options) => {
    if (!url.startsWith('https://sms.invalid/')) throw Error('unexpected delivery')
    process.send({ to: options.body.get('receptor'), code: options.body.get('token') })
    return Response.json({ return: { status: 200 } })
  }
  import('./server/index.js')
`

test('SMS sign-in and password recovery use independent single-use codes', { timeout: 60000 }, async t => {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise(resolve => probe.close(resolve))
  const url = 'http://127.0.0.1:' + port
  const messages = []
  for (let attempt = 0; attempt < 4; attempt++) {
    const data = await mkdtemp(join(tmpdir(), 'planb-login-'))
    const app = spawn(process.execPath, ['-e', boot], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, PLANB_DATA_DIR: data, DATABASE_URL: '', PORT: String(port), PLANB_HOST: '127.0.0.1',
        ADMIN_PASSWORD: 'local-test', SMTP_USER: 'test@example.invalid', SMTP_PASS: 'test',
        SMS_API_KEY: '', SMS_AUTH_API_KEY: 'local-test', SMS_API_BASE: 'https://sms.invalid' },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    })
    const closed = once(app, 'close')
    t.after(async () => {
      app.kill()
      await closed
      await rm(data, { recursive: true, force: true, maxRetries: 6 })
    })
    app.on('message', message => messages.push(message))
    let log = ''
    app.stdout.on('data', chunk => { log += chunk })
    app.stderr.on('data', chunk => { log += chunk })
    for (let i = 0; i < 300 && app.exitCode === null && !log.includes('Plan B API'); i++) await delay(100)
    if (attempt < 3 && log.includes('listen EACCES')) continue
    assert.ok(log.includes('Plan B API'), log)
    break
  }
  async function call(path, body, status, token = '', method = 'POST') {
    const res = await fetch(url + '/api/' + path, { method, body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-user-token': token } })
    const result = await res.json()
    assert.equal(res.status, status, path + ' ' + (result.error || ''))
    return result
  }
  async function challenge(path, contact, extra = {}) {
    const count = messages.length
    const { verify } = await call('auth/' + path, { contact, ...extra }, 202)
    for (let i = 0; i < 50 && messages.length === count; i++) await delay(10)
    const message = messages[count]
    assert.equal(message?.to, contact)
    assert.match(message.code, /^\d{5}$/)
    return { pendingId: verify.pendingId, code: message.code }
  }
  const contact = 'account@example.invalid'
  const password = 'initial-password'
  const signUp = await challenge('register', contact, { name: 'Sample', password })
  const first = await call('auth/register/verify', signUp, 201)
  const reset = await challenge('reset', contact)
  const newPassword = 'second-password'
  await call('auth/login/verify', reset, 410)
  await call('auth/reset/verify', { ...reset, newPassword, code: 'invalid' }, 400)
  await call('auth/reset/verify', { ...reset, newPassword: 'short' }, 400)
  const next = await call('auth/reset/verify', { ...reset, newPassword }, 200)
  assert.equal(next.user.id, first.user.id)
  await call('auth/reset/verify', { ...reset, newPassword }, 410)
  await call('auth/me', undefined, 401, first.token, 'GET')
  await call('auth/login', { contact, password }, 401)
  const login = await call('auth/login', { contact, password: newPassword }, 200)
  const mobile = '09123456789'
  await call('me', { contact: mobile }, 200, login.token, 'PATCH')
  const sms = await challenge('login/sms', mobile)
  await call('auth/reset/verify', { ...sms, newPassword }, 410)
  const member = await call('auth/login/verify', sms, 200)
  assert.equal(member.user.id, first.user.id)
  await call('auth/login/verify', sms, 410)
  const other = '09123456788'
  await call('me', { contact: other }, 200, member.token, 'PATCH')
  const recovery = await challenge('reset', other)
  await call('auth/reset/verify', { ...recovery, newPassword: 'third-password' }, 200)
  await call('auth/login', { contact: other, password: 'third-password' }, 200)
  const count = messages.length
  const unknown = await call('auth/reset', { contact: 'unknown@example.invalid' }, 202)
  assert.ok(unknown.verify.pendingId)
  assert.equal(messages.length, count)
})
