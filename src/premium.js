import { id } from './config.js'
import { openDB, state } from './db.js'
const gid = id.parse(process.argv[2]),
  days = Number(process.argv[3])
if (!Number.isInteger(days) || days < 0 || days > 365)
  throw Error('Use a guild ID and 0–365 days.')
const db = await openDB(process.env.DATABASE_URL)
try {
  await state(db, gid)
  await db.query(
    "UPDATE guilds SET premium_until=CASE WHEN $2::int=0 THEN null ELSE now()+$2::int*interval '1 day' END WHERE id=$1",
    [gid, days],
  )
  console.log('Manual grant updated. Paid subscriptions are unaffected.')
} finally {
  await db.end()
}
