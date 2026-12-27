// Tests for server/db.js: run with `npm test`.
//
// db.js keeps its state in the module and reads PLANB_DATA_DIR when it is loaded, so every step runs in a
// process of its own against a temporary data folder, the way the server itself starts and stops.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DB_JS = path.join(ROOT, 'server', 'db.js')

// Each data folder holds a whole PGlite database (about 54 MB), so every folder this file makes is removed once
// its tests have finished; left behind, they filled the system temp folder run after run.
const tempDirs = []
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true })
})

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planb-db-test-'))
  tempDirs.push(dir)
  return dir
}

/**
 * Runs `body` (the inside of an async function that receives the db.js exports as `db`) in a fresh process on
 * `dir`, and returns what it returns (as JSON).
 */
function step(dir, body, dbJs = DB_JS) {
  const script = `
    const db = await import(${JSON.stringify(pathToFileURL(dbJs).href)})
    const out = await (async () => { ${body} })()
    await db.closeDb()
    process.stdout.write('\\n@@' + JSON.stringify(out ?? null))
    process.exit(0)
  `
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT,
    env: { ...process.env, PLANB_DATA_DIR: dir, DATABASE_URL: '' },
    encoding: 'utf8',
  })
  if (run.status !== 0) throw new Error(`step failed (${run.status}):\n${run.stderr}\n${run.stdout}`)
  const marker = run.stdout.lastIndexOf('\n@@')
  return { out: JSON.parse(run.stdout.slice(marker + 3)), log: run.stdout.slice(0, marker) + run.stderr }
}

const SEED = `
  await db.initDb([{ id: 'c1', category: 'قهوه', name: 'اسپرسو', price: 85000, desc: 'دوبل' }])
  const s = db.loadDb()
  s.users.unshift({ id: 'u1', name: 'یک', token: 't1' })
  s.users.unshift({ id: 'u2', name: 'دو', token: 't2' })
  s.orders.unshift({ id: 'o1', createdAt: '2026-11-01T10:00:00.000Z', total: 1 })
  s.orders.unshift({ id: 'o2', createdAt: '2026-11-02T10:00:00.000Z', total: 2 })
  s.menu.push({ id: 'c2', category: 'چای', name: 'چای', price: 40000, desc: '', department: 'bar' })
  s.conversations.unshift({ id: 'k1', key: 'u1:u2', userIds: ['u1', 'u2'], messages: [
    { id: 'm1', fromUserId: 'u1', createdAt: '2026-11-01T10:00:00.000Z', text: 'سلام' },
    { id: 'm2', fromUserId: 'u2', createdAt: '2026-11-01T10:00:00.000Z', text: 'سلام به تو' },
  ] })
  s.settings = { menuOrder: ['c1', 'c2'], flags: { christmasTheme: false, skillsProjects: true } }
  s.seatCount = 30
  await db.saveDb(s)
  return s
`

/** The parts of the state a test compares (everything the app keeps). */
const KEYS = ['menu', 'users', 'staff', 'profiles', 'orders', 'proposals', 'projects', 'reservations', 'campaigns', 'conversations', 'settings', 'seatCount']
const pick = (s) => Object.fromEntries(KEYS.map((k) => [k, s[k]]))

test('a saved state reads back exactly, in the same order', () => {
  const dir = tempDir()
  const saved = step(dir, SEED).out
  const read = step(dir, `await db.initDb([]); return db.loadDb()`).out
  assert.deepEqual(pick(read), pick(saved))
  assert.deepEqual(read.users.map((u) => u.id), ['u2', 'u1'])
  assert.deepEqual(read.conversations[0].messages.map((m) => m.id), ['m1', 'm2'])
})

test('a save writes only the rows that changed', () => {
  const dir = tempDir()
  step(dir, SEED)
  const out = step(
    dir,
    `
    await db.initDb([])
    const pg = db.getPg()
    const versions = async () => Object.fromEntries((await pg.query(
      "SELECT 'users/' || id AS k, xmin::text AS v FROM users UNION ALL SELECT 'orders/' || id, xmin::text FROM orders " +
      "UNION ALL SELECT 'messages/' || id, xmin::text FROM messages UNION ALL SELECT 'conversations/' || id, xmin::text FROM conversations"
    )).rows.map((r) => [r.k, r.v]))
    const before = await versions()
    const s = db.loadDb()
    s.users.find((u) => u.id === 'u1').lastSeenAt = '2026-11-03T00:00:00.000Z'
    await db.saveDb(s)
    const after = await versions()
    return Object.keys(before).filter((k) => before[k] !== after[k])
  `,
  ).out
  assert.deepEqual(out, ['users/u1'])
})

test('a new message is one new row; the conversation moving to the top keeps every message', () => {
  const dir = tempDir()
  step(dir, SEED)
  const out = step(
    dir,
    `
    await db.initDb([])
    const pg = db.getPg()
    const before = (await pg.query('SELECT id, xmin::text AS v FROM messages')).rows
    const s = db.loadDb()
    s.conversations.unshift({ id: 'k2', key: 'u1:u3', userIds: ['u1', 'u3'], messages: [] })
    const conv = s.conversations.find((c) => c.id === 'k1')
    conv.messages.push({ id: 'm3', fromUserId: 'u1', createdAt: '2026-11-04T00:00:00.000Z', text: 'سه' })
    s.conversations = [conv, ...s.conversations.filter((c) => c.id !== 'k1')]
    await db.saveDb(s)
    const after = (await pg.query('SELECT id, xmin::text AS v FROM messages')).rows
    const unchanged = before.filter((b) => after.find((a) => a.id === b.id)?.v === b.v).map((b) => b.id)
    return { unchanged, count: after.length }
  `,
  ).out
  assert.deepEqual(out.unchanged.sort(), ['m1', 'm2'])
  assert.equal(out.count, 3)
  const read = step(dir, `await db.initDb([]); return db.loadDb()`).out
  assert.deepEqual(read.conversations.map((c) => c.id), ['k1', 'k2'])
  assert.deepEqual(read.conversations[0].messages.map((m) => m.text), ['سلام', 'سلام به تو', 'سه'])
})

test('deleted rows, messages and conversations stay deleted', () => {
  const dir = tempDir()
  step(dir, SEED)
  step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    s.users = s.users.filter((u) => u.id !== 'u1')
    s.conversations[0].messages = s.conversations[0].messages.filter((m) => m.id !== 'm1')
    await db.saveDb(s)
    s.menu = s.menu.filter((m) => m.id !== 'c2')
    await db.saveDb(s)
  `,
  )
  let read = step(dir, `await db.initDb([]); return db.loadDb()`).out
  assert.deepEqual(read.users.map((u) => u.id), ['u2'])
  assert.deepEqual(read.conversations[0].messages.map((m) => m.id), ['m2'])
  assert.deepEqual(read.menu.map((m) => m.id), ['c1'])
  step(dir, `await db.initDb([]); const s = db.loadDb(); s.conversations = []; await db.saveDb(s)`)
  read = step(dir, `await db.initDb([]); return { c: db.loadDb().conversations, n: (await db.getPg().query('SELECT count(*)::int AS n FROM messages')).rows[0].n }`).out
  assert.deepEqual(read, { c: [], n: 0 })
})

test('a new order and a reordered menu read back in the app’s order', () => {
  const dir = tempDir()
  step(dir, SEED)
  step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    s.orders.unshift({ id: 'o3', createdAt: '2026-11-05T10:00:00.000Z', total: 3 })
    s.menu = [s.menu[1], s.menu[0]]
    await db.saveDb(s)
  `,
  )
  const read = step(dir, `await db.initDb([]); return db.loadDb()`).out
  assert.deepEqual(read.orders.map((o) => o.id), ['o3', 'o2', 'o1'])
  assert.deepEqual(read.menu.map((m) => m.id), ['c2', 'c1'])
})

test('changes made while a save is running are saved too, and nothing in between is lost', () => {
  const dir = tempDir()
  step(dir, SEED)
  step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    const pending = []
    for (let i = 0; i < 50; i++) {
      s.orders.unshift({ id: 'n' + i, createdAt: new Date(Date.UTC(2026, 10, 10, 0, i)).toISOString(), total: i })
      pending.push(db.saveDb(s))
      if (i % 7 === 0) await new Promise((r) => setTimeout(r, 1))
    }
    await Promise.all(pending)
  `,
  )
  const read = step(dir, `await db.initDb([]); return db.loadDb().orders.length`).out
  assert.equal(read, 52)
})

test('a save that cannot be written is reported to whoever waits, and does not crash anyone who does not', () => {
  const dir = tempDir()
  step(dir, SEED)
  const out = step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    await db.getPg().close()
    s.users[0].name = 'دیگر'
    db.saveDb(s) // nobody waits on this one
    let failed = false
    try { await db.saveDb(s) } catch { failed = true }
    await new Promise((r) => setTimeout(r, 50))
    return failed
  `,
  ).out
  assert.equal(out, true)
})

test('changes the last run could not save are saved on the next start', () => {
  const dir = tempDir()
  const saved = step(dir, SEED).out
  saved.users[0].name = 'از فایل'
  fs.writeFileSync(path.join(dir, 'unsaved-snapshot.json'), JSON.stringify(saved))
  const read = step(dir, `await db.initDb([]); return db.loadDb()`).out
  assert.equal(read.users[0].name, 'از فایل')
  assert.ok(!fs.existsSync(path.join(dir, 'unsaved-snapshot.json')))
  assert.equal(step(dir, `await db.initDb([]); return db.loadDb().users[0].name`).out, 'از فایل')
})

test('a database written by the previous release is moved to the new layout without losing anything', (t) => {
  // The previous release's db.js, as committed before this change.
  let legacySource
  try {
    legacySource = execFileSync('git', ['show', 'ce24904:server/db.js'], { cwd: ROOT, encoding: 'utf8' })
  } catch {
    t.skip('the previous release is not in this checkout')
    return
  }
  const legacyJs = path.join(ROOT, 'server', `.legacy-db-${process.pid}.js`)
  fs.writeFileSync(legacyJs, legacySource)
  t.after(() => fs.rmSync(legacyJs, { force: true }))

  const dir = tempDir()
  const saved = step(dir, SEED, legacyJs).out
  const { out, log } = step(
    dir,
    `
    await db.initDb([])
    const pg = db.getPg()
    const inside = (await pg.query("SELECT count(*)::int AS n FROM conversations WHERE data ? 'messages'")).rows[0].n
    const rows = (await pg.query('SELECT count(*)::int AS n FROM messages')).rows[0].n
    return { state: db.loadDb(), inside, rows }
  `,
  )
  assert.match(log, /moved to the current layout/)
  assert.equal(out.inside, 0)
  assert.equal(out.rows, 2)
  // The old layout read lists back by id, not in the app's order; everything else must be the same.
  const byId = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id))
  for (const k of KEYS) {
    const a = Array.isArray(saved[k]) ? byId(saved[k]) : saved[k]
    const b = Array.isArray(out.state[k]) ? byId(out.state[k]) : out.state[k]
    assert.deepEqual(b, a, k)
  }
  // And a second start finds nothing left to move.
  assert.doesNotMatch(step(dir, `await db.initDb([]); return 1`).log, /moved to the current layout/)
})

test('missions and what members sent for them are kept, and read back in their order', () => {
  const dir = tempDir()
  step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    // A store with no members counts as empty at start (and is filled from db.json); this one has one.
    s.users.unshift({ id: 'u1', name: 'یک', token: 't1' })
    s.missions.unshift({ id: 'ms1', title: 'اول', description: '', active: true })
    s.missions.unshift({ id: 'ms2', title: 'دوم', description: 'متن', active: false })
    s.missionSubmissions.unshift({ id: 'sb1', missionId: 'ms1', userId: 'u1', status: 'approved', photo: { id: 'p1' } })
    await db.saveDb(s)
    `,
  )
  const read = step(dir, `await db.initDb([]); const s = db.loadDb(); return { missions: s.missions, subs: s.missionSubmissions }`).out
  assert.deepEqual(read.missions.map((m) => [m.id, m.active]), [['ms2', false], ['ms1', true]])
  assert.deepEqual(read.subs.map((x) => [x.id, x.status, x.photo.id]), [['sb1', 'approved', 'p1']])
})

test('expenses are kept, newest first, with their receipt photo', () => {
  const dir = tempDir()
  step(
    dir,
    `
    await db.initDb([])
    const s = db.loadDb()
    s.users.unshift({ id: 'u1', name: 'یک', token: 't1' })
    s.expenses.unshift({ id: 'e1', description: 'شیر', amount: 450000, photo: null, by: 'مالک', createdAt: '2026-11-25T08:00:00Z' })
    s.expenses.unshift({ id: 'e2', description: 'قهوه', amount: 1200000, photo: { id: 'r1', mime: 'image/jpeg' }, by: 'مدیر', createdAt: '2026-11-25T09:00:00Z' })
    await db.saveDb(s)
    `,
  )
  const read = step(dir, `await db.initDb([]); return db.loadDb().expenses`).out
  assert.deepEqual(read.map((e) => [e.id, e.amount, e.photo?.id ?? null]), [['e2', 1200000, 'r1'], ['e1', 450000, null]])
})
