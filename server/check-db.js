import { flushDb, getPg, initDb, loadDb } from './db.js'

const defaultMenu = [
  { id: 'c1', category: 'قهوه', name: 'اسپرسو', price: 85000, desc: 'شات دوبل کلاسیک' },
]

const info = await initDb(defaultMenu)
const db = loadDb()
const pg = getPg()

const counts = await pg.query(`
  SELECT
    (SELECT COUNT(*)::int FROM users) AS users,
    (SELECT COUNT(*)::int FROM staff) AS staff,
    (SELECT COUNT(*)::int FROM profiles) AS profiles,
    (SELECT COUNT(*)::int FROM menu_items) AS menu,
    (SELECT COUNT(*)::int FROM projects) AS projects,
    (SELECT COUNT(*)::int FROM proposals) AS proposals,
    (SELECT COUNT(*)::int FROM orders) AS orders,
    (SELECT COUNT(*)::int FROM reservations) AS reservations,
    (SELECT COUNT(*)::int FROM conversations) AS conversations
`)

await flushDb()

console.log(
  JSON.stringify(
    {
      ok: true,
      imported: info.imported,
      cache: {
        users: db.users.length,
        staff: db.staff.length,
        profiles: db.profiles.length,
        menu: db.menu.length,
        projects: db.projects.length,
        proposals: db.proposals.length,
        orders: db.orders.length,
        reservations: db.reservations.length,
        conversations: db.conversations.length,
        seatCount: db.seatCount,
      },
      tables: counts.rows[0],
    },
    null,
    2,
  ),
)
process.exit(0)
