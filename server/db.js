import { createHash } from 'crypto'
import fs from 'fs'
import net from 'net'
import path from 'path'
import { fileURLToPath } from 'url'
import { PGlite } from '@electric-sql/pglite'
import pgDriver from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// PLANB_DATA_DIR points the app at another data folder (tests run against a copy, never the real one).
const DATA_DIR = process.env.PLANB_DATA_DIR || path.join(__dirname, '..', 'data')
const JSON_PATH = path.join(DATA_DIR, 'db.json')
const PGLITE_DIR = path.join(DATA_DIR, 'pglite')

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })

/**
 * Where the data lives. With DATABASE_URL set it is a Postgres server somewhere else (the café machine runs the
 * app, the rented server keeps the database); without it, the embedded Postgres in data/pglite, as before.
 * Either way the app answers from the copy it holds in memory and writes changes through in the background, so
 * a slow or briefly unreachable database never makes a customer wait, unless the route chooses to (see saveDb).
 */
const DATABASE_URL = process.env.DATABASE_URL || ''
const REMOTE = Boolean(DATABASE_URL)
/** What could not be saved before the app had to stop; saved again on the next start. */
const UNSAVED_PATH = path.join(DATA_DIR, 'unsaved-snapshot.json')
const RETRY_MS = 5_000
/** How long a shutdown waits for the last save before writing the snapshot file instead. */
const SHUTDOWN_SAVE_MS = 10_000

/**
 * One server per data folder. A second server on the same database does not fail loudly: it opens the same
 * files, and the two overwrite each other until the store no longer opens (this is how the database was lost on
 * 2026-11-19). So the first thing a start does is take this lock, and a start that finds a live owner stops.
 */
const LOCK_PATH = path.join(DATA_DIR, 'server.lock')
/**
 * The lock itself is a loopback port derived from the data folder's path: only one process can hold it, the
 * system frees it the moment that process dies, and nobody can delete it (a lock file alone was removed by
 * another tool within a minute of being written). The file only records the owner's pid for the error message.
 */
const LOCK_PORT_BASE = 49_152
const LOCK_PORT_SPAN = 16_000
const lockPort =
  LOCK_PORT_BASE + (createHash('sha1').update(path.resolve(DATA_DIR)).digest().readUInt32BE(0) % LOCK_PORT_SPAN)
let lockHolder = null

function takeServerLock() {
  return new Promise((resolve, reject) => {
    const holder = net.createServer()
    holder.once('error', (err) => {
      let owner = ''
      try {
        owner = fs.readFileSync(LOCK_PATH, 'utf8').trim()
      } catch {
        // No pid on record; the port still says somebody is there.
      }
      reject(
        err.code === 'EADDRINUSE'
          ? new Error(
              `Another PlanB server${owner ? ` (pid ${owner})` : ''} is already using ${DATA_DIR}. Stop it first; two servers on one database destroy it.`,
            )
          : err,
      )
    })
    holder.listen({ port: lockPort, host: '127.0.0.1', exclusive: true }, () => {
      holder.unref() // holding the lock must not keep a finished process alive
      lockHolder = holder
      fs.writeFileSync(LOCK_PATH, String(process.pid))
      process.once('exit', releaseServerLock)
      resolve()
    })
  })
}

function releaseServerLock() {
  lockHolder?.close()
  try {
    if (fs.readFileSync(LOCK_PATH, 'utf8').trim() === String(process.pid)) fs.unlinkSync(LOCK_PATH)
  } catch {
    // Already gone.
  }
}

/** The open database: PGlite, or `remoteClient` with the same four methods (query, exec, transaction, close). */
let pg = null
/** @type {any} */
let cache = null
/** The save in flight, if any. Saves do not queue up: one runs, and at most one more follows with the newest data. */
let saving = null
/**
 * Whether drain() is running. It is cleared by drain() itself in the same step that finds nothing left to save,
 * so a saveDb() call can never fall in a gap where the old drain has finished but still looks busy (its change
 * would then wait for some later save).
 */
let draining = false
let dirty = false
/** Callers waiting for their change to reach the database; the next save attempt answers them all. */
let waiters = []
/**
 * What the database holds, as the last successful save left it (a snapshot: see takeSnapshot). Each save
 * writes only the rows that differ from it.
 */
let written = null

/** A node-postgres pool behind the few PGlite methods this file uses. */
function remoteClient(url) {
  const pool = new pgDriver.Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10_000 })
  // An idle connection dropped by the network must not crash the process; the next query opens a new one.
  pool.on('error', (err) => console.error('Postgres connection lost:', err.message))
  return {
    closed: false,
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    async transaction(work) {
      const client = await pool.connect()
      // A connection that drops while it is checked out emits 'error' on the client itself; with nobody
      // listening that would take the whole app down. The query in flight rejects anyway, which is handled.
      let broken = null
      const onError = (err) => {
        broken = err
      }
      client.on('error', onError)
      try {
        await client.query('BEGIN')
        await work({ query: (sql, params) => client.query(sql, params), exec: (sql) => client.query(sql) })
        await client.query('COMMIT')
      } catch (err) {
        broken = broken || err
        await client.query('ROLLBACK').catch(() => undefined)
        throw err
      } finally {
        client.removeListener('error', onError)
        // Passing the error makes the pool throw this connection away instead of handing it out again.
        client.release(broken || undefined)
      }
    },
    async close() {
      this.closed = true
      await pool.end()
    },
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_config (
  id TEXT PRIMARY KEY,
  seat_count INT NOT NULL DEFAULT 20
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  price INT NOT NULL,
  "desc" TEXT NOT NULL DEFAULT ''
);
-- A menu item's photo (2026-11-22): { id, mime, size, updatedAt } of its file in media/, or null for none.
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS photo JSONB;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS department TEXT CHECK (department IN ('bar', 'kitchen'));

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  from_user_id TEXT,
  to_user_id TEXT,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- The café's store: each ingredient with its stock; each menu item's recipe (keyed by the menu item's id); and
-- every change to a stock (served, received, counted), newest kept.
CREATE TABLE IF NOT EXISTS ingredients (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- What staff members changed through the admin panel, and who.
CREATE TABLE IF NOT EXISTS staff_audit (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- Members' reports about other members, for the staff.
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- Missions the staff set for members, and what members sent to show one done (a screenshot), with the staff's
-- decision (missions.js, 2026-11-24).
CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS mission_submissions (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  data JSONB NOT NULL
);

-- A conversation's row holds everything but its messages; those are rows of their own, so a new message is
-- one small insert instead of a rewrite of the whole conversation.
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  key TEXT UNIQUE NOT NULL,
  data JSONB NOT NULL
);

-- seq is given once, when the message is first written, and never changes: it is the order of the messages
-- in their conversation (they are only ever appended).
CREATE TABLE IF NOT EXISTS messages (
  conversation_id TEXT NOT NULL,
  id TEXT NOT NULL,
  seq BIGSERIAL,
  created_at TIMESTAMPTZ,
  data JSONB NOT NULL,
  PRIMARY KEY (conversation_id, id)
);

-- The order of each list as the app holds it (newest member first, the menu in its chosen order, and so on).
-- Kept apart from the rows, so moving one item to the top rewrites one short list instead of every row.
CREATE TABLE IF NOT EXISTS row_order (
  name TEXT PRIMARY KEY,
  ids JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_user ON profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_proposals_from ON proposals(from_user_id);
CREATE INDEX IF NOT EXISTS idx_proposals_to ON proposals(to_user_id);
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);
CREATE INDEX IF NOT EXISTS idx_messages_order ON messages(conversation_id, seq);
`

function dataUpsert(table) {
  return `INSERT INTO ${table} (id, data) SELECT e->>'id', e FROM jsonb_array_elements($1::jsonb) e
    ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`
}

/**
 * The lists the app keeps, each a table of rows keyed by `id`.
 *  - list:    the property of the in-memory state
 *  - ordered: the list's order is stored in row_order. Orders are not: they are read back newest first, which is
 *             how the app keeps them, and storing their order would rewrite an ever longer list on every order.
 *  - upsert:  writes the rows given as one JSON array ($1)
 */
const LISTS = [
  {
    table: 'menu_items',
    list: 'menu',
    ordered: true,
    upsert: `INSERT INTO menu_items (id, category, name, price, "desc", photo, department)
      SELECT e->>'id', e->>'category', e->>'name', (e->>'price')::int, COALESCE(e->>'desc', ''),
        NULLIF(e->'photo', 'null'::jsonb), e->>'department'
      FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name,
        price = EXCLUDED.price, "desc" = EXCLUDED."desc", photo = EXCLUDED.photo, department = EXCLUDED.department`,
  },
  { table: 'users', list: 'users', ordered: true, upsert: dataUpsert('users') },
  { table: 'ingredients', list: 'ingredients', ordered: true, upsert: dataUpsert('ingredients') },
  { table: 'recipes', list: 'recipes', ordered: false, upsert: dataUpsert('recipes') },
  { table: 'stock_moves', list: 'stockMoves', ordered: true, upsert: dataUpsert('stock_moves') },
  { table: 'expenses', list: 'expenses', ordered: true, upsert: dataUpsert('expenses') },
  { table: 'reports', list: 'reports', ordered: true, upsert: dataUpsert('reports') },
  { table: 'missions', list: 'missions', ordered: true, upsert: dataUpsert('missions') },
  { table: 'mission_submissions', list: 'missionSubmissions', ordered: true, upsert: dataUpsert('mission_submissions') },
  { table: 'staff_audit', list: 'staffAudit', ordered: true, upsert: dataUpsert('staff_audit') },
  { table: 'staff', list: 'staff', ordered: true, upsert: dataUpsert('staff') },
  {
    table: 'profiles',
    list: 'profiles',
    ordered: true,
    upsert: `INSERT INTO profiles (id, user_id, data)
      SELECT e->>'id', e->>'userId', e FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, data = EXCLUDED.data`,
  },
  {
    table: 'orders',
    list: 'orders',
    ordered: false,
    upsert: `INSERT INTO orders (id, created_at, data)
      SELECT e->>'id', (e->>'createdAt')::timestamptz, e FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET created_at = EXCLUDED.created_at, data = EXCLUDED.data`,
  },
  {
    table: 'proposals',
    list: 'proposals',
    ordered: true,
    upsert: `INSERT INTO proposals (id, from_user_id, to_user_id, data)
      SELECT e->>'id', e->>'fromUserId', e->>'toUserId', e FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET from_user_id = EXCLUDED.from_user_id, to_user_id = EXCLUDED.to_user_id,
        data = EXCLUDED.data`,
  },
  {
    table: 'projects',
    list: 'projects',
    ordered: true,
    upsert: `INSERT INTO projects (id, owner_id, data)
      SELECT e->>'id', e->>'ownerId', e FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, data = EXCLUDED.data`,
  },
  { table: 'reservations', list: 'reservations', ordered: true, upsert: dataUpsert('reservations') },
  { table: 'campaigns', list: 'campaigns', ordered: true, upsert: dataUpsert('campaigns') },
  {
    table: 'conversations',
    list: 'conversations',
    ordered: true,
    upsert: `INSERT INTO conversations (id, key, data)
      SELECT e->>'id', e->>'key', e FROM jsonb_array_elements($1::jsonb) e
      ON CONFLICT (id) DO UPDATE SET key = EXCLUDED.key, data = EXCLUDED.data`,
  },
]

// WITH ORDINALITY ... ORDER BY keeps the array's order, so new messages get their seq in the order they were sent.
const MESSAGES_UPSERT = `INSERT INTO messages (conversation_id, id, created_at, data)
  SELECT t.e->>'c', t.e->'m'->>'id', (t.e->'m'->>'createdAt')::timestamptz, t.e->'m'
  FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS t(e, n)
  ORDER BY t.n
  ON CONFLICT (conversation_id, id) DO UPDATE SET created_at = EXCLUDED.created_at, data = EXCLUDED.data`

const MESSAGES_DELETE = `DELETE FROM messages m
  USING jsonb_to_recordset($1::jsonb) AS x(c TEXT, id TEXT)
  WHERE m.conversation_id = x.c AND m.id = x.id`

function emptyDb(defaultMenu = []) {
  return {
    menu: structuredClone(defaultMenu),
    orders: [],
    profiles: [],
    users: [],
    proposals: [],
    projects: [],
    staff: [],
    reservations: [],
    campaigns: [],
    ingredients: [],
    recipes: [],
    stockMoves: [],
    expenses: [],
    reports: [],
    missions: [],
    missionSubmissions: [],
    staffAudit: [],
    // Staff-controlled switches and lists (feature flags, the IP allow-list); one row, read as one object.
    settings: {},
    conversations: [],
    seatCount: 20,
  }
}

/** Puts rows in the stored order; rows the order does not name follow in the order given (by id). */
function inStoredOrder(rows, ids) {
  if (!Array.isArray(ids)) return rows
  const byId = new Map(rows.map((r) => [r.id, r]))
  const out = []
  for (const id of ids) {
    const row = byId.get(id)
    if (row) {
      out.push(row)
      byId.delete(id)
    }
  }
  return out.concat([...byId.values()])
}

async function tableExists(client, table) {
  const found = await client.query('SELECT to_regclass($1)::text AS t', [table])
  return Boolean(found.rows[0]?.t)
}

/**
 * Reads the whole state. Also reads a database written by an older release (no messages or row_order table,
 * messages kept inside each conversation); `legacy` then says it must be rewritten in the current layout.
 */
async function hydrate(client = pg) {
  const db = emptyDb()

  const cfg = await client.query('SELECT seat_count FROM app_config WHERE id = $1', ['main'])
  if (cfg.rows[0]) db.seatCount = Number(cfg.rows[0].seat_count) || 20

  const hasOrder = await tableExists(client, 'row_order')
  const order = new Map()
  if (hasOrder) {
    for (const r of (await client.query('SELECT name, ids FROM row_order')).rows) order.set(r.name, r.ids)
  }

  const menu = await client.query('SELECT id, category, name, price, "desc", photo, department FROM menu_items ORDER BY id')
  const menuRows = menu.rows.map((r) => ({
    id: r.id,
    category: r.category,
    name: r.name,
    price: Number(r.price),
    desc: r.desc || '',
    ...(r.photo ? { photo: r.photo } : {}),
    ...(r.department ? { department: r.department } : {}),
  }))
  db.menu = inStoredOrder(menuRows, order.get('menu_items'))

  for (const { table, list, ordered } of LISTS) {
    if (table === 'menu_items' || table === 'orders') continue
    const rows = (await client.query(`SELECT data FROM ${table} ORDER BY id`)).rows.map((r) => r.data)
    db[list] = ordered ? inStoredOrder(rows, order.get(table)) : rows
  }
  const orders = await client.query('SELECT data FROM orders ORDER BY created_at DESC NULLS LAST, id')
  db.orders = orders.rows.map((r) => r.data)

  const settings = await client.query(`SELECT data FROM settings WHERE key = 'main'`)
  db.settings = settings.rows[0]?.data || {}

  // Messages come from their own table; a conversation written by an older release still carries them inside.
  let legacy = !hasOrder
  const byConversation = new Map()
  if (await tableExists(client, 'messages')) {
    const messages = await client.query('SELECT conversation_id, data FROM messages ORDER BY conversation_id, seq')
    for (const r of messages.rows) {
      if (!byConversation.has(r.conversation_id)) byConversation.set(r.conversation_id, [])
      byConversation.get(r.conversation_id).push(r.data)
    }
  } else {
    legacy = true
  }
  for (const conv of db.conversations) {
    const stored = byConversation.get(conv.id)
    if (stored) {
      conv.messages = stored
    } else if (Array.isArray(conv.messages) && conv.messages.length) {
      legacy = true // still inside the conversation: the rewrite moves them out
    } else {
      conv.messages = []
    }
  }

  return { db, legacy }
}

const warned = new Set()
function warnOnce(message) {
  if (warned.has(message)) return
  warned.add(message)
  console.warn(message)
}

/**
 * What the database should hold for this state, row by row as JSON text. Taken in one synchronous step, so no
 * request can change the state halfway through: everything one save writes belongs to the same moment.
 * Rows without an id cannot be stored and are left out with a warning; of two rows with one id, the first wins.
 */
function takeSnapshot(db) {
  const snap = { tables: new Map(), order: new Map(), messages: new Map(), settings: '', seatCount: 20 }
  for (const { table, list, ordered } of LISTS) {
    const rows = new Map()
    for (const item of db[list] || []) {
      if (!item || typeof item.id !== 'string' || !item.id) {
        warnOnce(`${table}: a row without an id is not saved`)
        continue
      }
      if (rows.has(item.id)) {
        warnOnce(`${table}: two rows share the id ${item.id}; only the first is saved`)
        continue
      }
      if (table === 'conversations') {
        const { messages, ...rest } = item
        rows.set(item.id, JSON.stringify({ ...rest, key: item.key || item.id }))
        for (const m of Array.isArray(messages) ? messages : []) {
          if (!m || typeof m.id !== 'string' || !m.id) {
            warnOnce(`messages: a message without an id is not saved (conversation ${item.id})`)
            continue
          }
          const k = `${item.id}\u0000${m.id}`
          if (!snap.messages.has(k)) snap.messages.set(k, JSON.stringify({ c: item.id, m }))
        }
      } else if (table === 'menu_items') {
        const { id, category, name, price, desc, photo, department } = item
        rows.set(id, JSON.stringify({ id, category, name, price, desc: desc || '', photo: photo || null, department }))
      } else {
        rows.set(item.id, JSON.stringify(item))
      }
    }
    snap.tables.set(table, rows)
    if (ordered) snap.order.set(table, JSON.stringify([...rows.keys()]))
  }
  snap.settings = JSON.stringify(db.settings || {})
  snap.seatCount = Number(db.seatCount) || 20
  return snap
}

/** What differs between two snapshots. A null `before` stands for an empty database. */
function changes(before, after) {
  const upserts = new Map()
  const deletes = new Map()
  for (const [table, rows] of after.tables) {
    const old = before?.tables.get(table)
    const changed = []
    for (const [id, json] of rows) if (old?.get(id) !== json) changed.push(json)
    const gone = old ? [...old.keys()].filter((id) => !rows.has(id)) : []
    if (changed.length) upserts.set(table, changed)
    if (gone.length) deletes.set(table, gone)
  }
  const newMessages = []
  for (const [k, json] of after.messages) if (before?.messages.get(k) !== json) newMessages.push(json)
  const goneMessages = []
  if (before) {
    for (const k of before.messages.keys()) {
      if (after.messages.has(k)) continue
      const [c, id] = k.split('\u0000')
      goneMessages.push({ c, id })
    }
  }
  return {
    upserts,
    deletes,
    newMessages,
    goneMessages,
    order: [...after.order].filter(([table, ids]) => before?.order.get(table) !== ids),
    settings: before?.settings !== after.settings,
    seatCount: before?.seatCount !== after.seatCount,
  }
}

function nothingChanged(c) {
  return (
    !c.upserts.size &&
    !c.deletes.size &&
    !c.newMessages.length &&
    !c.goneMessages.length &&
    !c.order.length &&
    !c.settings &&
    !c.seatCount
  )
}

/**
 * Writes a snapshot in one transaction. Given the `previous` snapshot it writes only what changed since; given
 * null it empties every table and writes everything. Each table takes one statement however many of its rows
 * changed, which matters when the database is a network away. Returns the number of rows written or deleted.
 */
async function writeSnapshot(snap, previous, client = pg) {
  const c = changes(previous, snap)
  if (previous && nothingChanged(c)) return 0
  let count = 0
  await client.transaction(async (tx) => {
    if (!previous) {
      for (const { table } of LISTS) await tx.exec(`DELETE FROM ${table}`)
      await tx.exec('DELETE FROM messages')
      await tx.exec('DELETE FROM row_order')
      await tx.exec('DELETE FROM settings')
    }
    // Deletes first: a conversation's key is unique, and a new row may reuse the key of one that went.
    for (const [table, ids] of c.deletes) {
      await tx.query(`DELETE FROM ${table} WHERE id = ANY($1::text[])`, [ids])
      count += ids.length
    }
    if (c.goneMessages.length) {
      await tx.query(MESSAGES_DELETE, [JSON.stringify(c.goneMessages)])
      count += c.goneMessages.length
    }
    for (const { table, upsert } of LISTS) {
      const rows = c.upserts.get(table)
      if (!rows) continue
      await tx.query(upsert, [`[${rows.join(',')}]`])
      count += rows.length
    }
    if (c.newMessages.length) {
      await tx.query(MESSAGES_UPSERT, [`[${c.newMessages.join(',')}]`])
      count += c.newMessages.length
    }
    for (const [table, ids] of c.order) {
      await tx.query(
        `INSERT INTO row_order (name, ids) VALUES ($1, $2::jsonb) ON CONFLICT (name) DO UPDATE SET ids = EXCLUDED.ids`,
        [table, ids],
      )
    }
    if (c.settings) {
      await tx.query(
        `INSERT INTO settings (key, data) VALUES ('main', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`,
        [snap.settings],
      )
    }
    if (c.seatCount) {
      await tx.query(
        `INSERT INTO app_config (id, seat_count) VALUES ('main', $1)
         ON CONFLICT (id) DO UPDATE SET seat_count = EXCLUDED.seat_count`,
        [snap.seatCount],
      )
    }
  })
  return count
}

/** Replaces everything a database holds with this state; returns the snapshot now written. */
async function writeAll(db, client = pg) {
  const snap = takeSnapshot(db)
  await writeSnapshot(snap, null, client)
  return snap
}

async function importJsonIfEmpty(defaultMenu) {
  if (!(await isEmpty(pg))) return false
  if (!fs.existsSync(JSON_PATH)) {
    const fresh = emptyDb(defaultMenu)
    await writeAll(fresh)
    return true
  }
  const raw = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'))
  const db = {
    ...emptyDb(defaultMenu),
    ...raw,
    menu: Array.isArray(raw.menu) && raw.menu.length ? raw.menu : defaultMenu,
    users: Array.isArray(raw.users) ? raw.users : [],
    staff: Array.isArray(raw.staff) ? raw.staff : [],
    profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    proposals: Array.isArray(raw.proposals) ? raw.proposals : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    reservations: Array.isArray(raw.reservations) ? raw.reservations : [],
    campaigns: Array.isArray(raw.campaigns) ? raw.campaigns : [],
    ingredients: Array.isArray(raw.ingredients) ? raw.ingredients : [],
    recipes: Array.isArray(raw.recipes) ? raw.recipes : [],
    stockMoves: Array.isArray(raw.stockMoves) ? raw.stockMoves : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    reports: Array.isArray(raw.reports) ? raw.reports : [],
    missions: Array.isArray(raw.missions) ? raw.missions : [],
    missionSubmissions: Array.isArray(raw.missionSubmissions) ? raw.missionSubmissions : [],
    staffAudit: Array.isArray(raw.staffAudit) ? raw.staffAudit : [],
    settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {},
    conversations: Array.isArray(raw.conversations) ? raw.conversations : [],
    seatCount: Number(raw.seatCount) || 20,
  }
  await writeAll(db)
  // backup json once
  const bak = path.join(DATA_DIR, `db.json.pre-pg.${Date.now()}.bak`)
  try {
    fs.copyFileSync(JSON_PATH, bak)
  } catch {
    // ignore
  }
  return true
}

function clearStalePgliteLock() {
  const pidPath = path.join(PGLITE_DIR, 'postmaster.pid')
  if (!fs.existsSync(pidPath)) return
  try {
    const first = fs.readFileSync(pidPath, 'utf8').split('\n')[0]?.trim()
    const pid = Number(first)
    if (Number.isFinite(pid) && pid > 0) {
      try {
        process.kill(pid, 0)
        // process still alive — leave lock alone
        return
      } catch {
        // ESRCH etc — stale
      }
    }
    fs.unlinkSync(pidPath)
  } catch {
    // ignore
  }
}

async function isEmpty(client) {
  const users = await client.query('SELECT COUNT(*)::int AS n FROM users')
  const menu = await client.query('SELECT COUNT(*)::int AS n FROM menu_items')
  return (users.rows[0]?.n || 0) === 0 && (menu.rows[0]?.n || 0) === 0
}

/**
 * First start against a new remote database: it is filled from this machine's own embedded database, so moving
 * the data to a server is just "set DATABASE_URL and start". data/pglite is only read and stays as it was.
 */
async function copyLocalToRemoteIfEmpty() {
  if (!(await isEmpty(pg)) || !fs.existsSync(PGLITE_DIR)) return false
  clearStalePgliteLock()
  const local = new PGlite(PGLITE_DIR)
  await local.waitReady
  try {
    const { db: data } = await hydrate(local)
    await writeAll(data)
    console.log(
      `Remote database was empty: copied this machine's data to it (users=${data.users.length}, orders=${data.orders.length}, conversations=${data.conversations.length})`,
    )
    return true
  } finally {
    await local.close()
  }
}

/**
 * Reads the state into memory and records what the database holds. A database an older release wrote is
 * rewritten once in the current layout; changes the last run could not save are saved now (they are newer).
 */
async function loadState() {
  const { db, legacy } = await hydrate()
  cache = db
  if (legacy) {
    written = await writeAll(cache)
    console.log('Database moved to the current layout (messages and list order now have tables of their own)')
  } else {
    written = takeSnapshot(cache)
  }
  if (fs.existsSync(UNSAVED_PATH)) {
    cache = JSON.parse(fs.readFileSync(UNSAVED_PATH, 'utf8'))
    written = await writeAll(cache)
    fs.renameSync(UNSAVED_PATH, `${UNSAVED_PATH}.saved-${Date.now()}`)
    console.log('Saved the changes left over from the last run to the database')
  }
}

export async function initDb(defaultMenu = []) {
  await takeServerLock()
  if (REMOTE) {
    // A remote database that cannot be reached stops the start with the real error. Nothing local is rebuilt,
    // moved or deleted because of it.
    pg = remoteClient(DATABASE_URL)
    await pg.exec(SCHEMA_SQL)
    const copied = await copyLocalToRemoteIfEmpty()
    const imported = copied || (await importJsonIfEmpty(defaultMenu))
    await loadState()
    if (!cache.menu?.length) cache.menu = structuredClone(defaultMenu)
    return { imported, seatCount: cache.seatCount, users: cache.users.length, remote: true }
  }
  clearStalePgliteLock()
  try {
    pg = new PGlite(PGLITE_DIR)
    await pg.waitReady
  } catch (err) {
    // Corrupt / hard-killed store: rebuild from db.json. The store that would not open is moved aside, never
    // deleted: db.json is only as new as the last import, so that folder may hold the only copy of newer data.
    const aside = `${PGLITE_DIR}.broken-${Date.now()}`
    console.warn(
      `PGlite open failed, rebuilding from JSON (the old store is kept at ${aside})…`,
      err?.message || err,
    )
    fs.renameSync(PGLITE_DIR, aside)
    pg = new PGlite(PGLITE_DIR)
    await pg.waitReady
  }
  await pg.exec(SCHEMA_SQL)
  const imported = await importJsonIfEmpty(defaultMenu)
  await loadState()
  // With everything read, the store is compacted before the server starts taking requests.
  await reclaimSpace(true)
  if (!cache.menu?.length) cache.menu = structuredClone(defaultMenu)
  return { imported, seatCount: cache.seatCount, users: cache.users.length, remote: false }
}

export function loadDb() {
  if (!cache) throw new Error('دیتابیس هنوز آماده نشده')
  return cache
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The embedded database never reclaims the space of rows it has replaced by itself (it runs without the
// background worker a full Postgres has for that). A save now replaces only the rows that changed, so the store
// grows far more slowly than when every save replaced every row (a 95 MB store once reached 3.4 GB in a day),
// but it still grows. So the space is handed back here: completely when the server starts, and marked for
// reuse every so many saves while it runs.
const RECLAIM_EVERY_SAVES = 100
let savesSinceReclaim = 0

async function reclaimSpace(full) {
  if (REMOTE || !pg || pg.closed) return
  try {
    await pg.exec(full ? 'VACUUM FULL' : 'VACUUM')
  } catch (err) {
    // Housekeeping only: the data is untouched if it fails, the store just stays larger than it need be.
    console.warn('Reclaiming database space failed:', err?.message || err)
  }
}

/**
 * Saves until nothing newer is waiting. A failed save (the remote database is unreachable, the disk is full)
 * leaves `written` as it was, so the next attempt, a few seconds later, writes those rows again; this goes on
 * for as long as it takes while the app keeps running on its in-memory copy. Callers waiting on the failed
 * attempt are told; their change stays queued.
 */
async function drain() {
  for (;;) {
    if (!dirty) {
      draining = false
      return
    }
    dirty = false
    const answering = waiters
    waiters = []
    try {
      const snap = takeSnapshot(cache)
      await writeSnapshot(snap, written)
      written = snap
      for (const w of answering) w.resolve()
      savesSinceReclaim += 1
      if (savesSinceReclaim >= RECLAIM_EVERY_SAVES) {
        savesSinceReclaim = 0
        await reclaimSpace(false)
      }
    } catch (err) {
      console.error('Postgres persist failed:', err?.message || err)
      dirty = true
      if (!pg || pg.closed) {
        // Nothing will ever be saved again: everybody still waiting is told now.
        for (const w of [...answering, ...waiters]) w.reject(err)
        waiters = []
        draining = false
        return
      }
      for (const w of answering) w.reject(err)
      await pause(RETRY_MS)
    }
  }
}

/**
 * Queues the current state for saving and returns at once. The promise it returns settles when that state has
 * reached the database: it resolves once written, and rejects if that attempt failed (the change stays queued
 * and is retried). Routes whose answer must mean "stored" (orders, sign-up, staff changes) await it; the rest
 * don't need to.
 */
export function saveDb(db) {
  cache = db
  dirty = true
  const done = new Promise((resolve, reject) => waiters.push({ resolve, reject }))
  // A caller that does not await must not turn a failed save into an unhandled rejection (a crash).
  done.catch(() => undefined)
  if (!draining) {
    draining = true
    saving = drain()
  }
  return done
}

export async function flushDb() {
  while (draining) await saving
}

/**
 * Waits for pending writes and shuts the database down cleanly. If they cannot be written in time (the remote
 * database is unreachable, the disk is full), the unsaved state goes to data/unsaved-snapshot.json and is saved
 * from there on the next start.
 */
export async function closeDb() {
  if (!pg || pg.closed) return
  const saved = await Promise.race([flushDb().then(() => !dirty), pause(SHUTDOWN_SAVE_MS).then(() => false)])
  if (!saved) {
    fs.writeFileSync(UNSAVED_PATH, JSON.stringify(cache))
    console.error(`The last changes could not be saved: they were written to ${UNSAVED_PATH}`)
  }
  await pg.close().catch((err) => console.error('Closing the database failed:', err?.message || err))
}

export function getPg() {
  return pg
}
