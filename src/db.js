import pg from 'pg'
import { readFileSync } from 'node:fs'
import { settings, check } from './config.js'
export async function openDB(url, { initialize = true } = {}) {
  const db = new pg.Pool({
    connectionString: url,
    max: 12,
    // Allow an idle Neon compute to wake when the dashboard starts.
    connectionTimeoutMillis: initialize ? 6000 : 15000,
    statement_timeout: 10000,
  })
  db.on('error', () => console.error('Database connection interrupted'))
  try {
    // The separate web service uses the worker's existing schema. Never run
    // DDL or take the worker lock on dashboard starts or cold wakes.
    if (!initialize) {
      await db.query('SELECT 1 FROM sessions LIMIT 0')
      return db
    }
    await transaction(db, async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtext('vamp:schema:v1'))")
      await c.query(
        readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'),
      )
    })
  } catch (e) {
    await db.end()
    throw e
  }
  return db
}
export async function transaction(db, fn) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    const result = await fn(c)
    await c.query('COMMIT')
    return result
  } catch (e) {
    await c.query('ROLLBACK')
    throw e
  } finally {
    c.release()
  }
}
export async function state(db, guild) {
  const sql = `SELECT g.settings,g.auto_author,g.revision,g.branded, l.uid AS sponsor,
     greatest(g.premium_until,g.paid_until,scope.eligible) AS premium_until,
     coalesce(greatest(g.premium_until,g.paid_until,scope.eligible)>now(),false) AS premium
     FROM guilds g LEFT JOIN premium_links l ON l.guild=g.id
     LEFT JOIN subscribers u ON u.uid=l.uid
     LEFT JOIN LATERAL (SELECT least(u.paid_until,l.verified_at+interval '10 minutes') AS eligible
     WHERE u.paid_until>now()) scope ON true WHERE g.id=$1`
  let row = (await db.query(sql, [guild])).rows[0]
  if (!row) {
    await db.query(
      'INSERT INTO guilds(id) VALUES ($1) ON CONFLICT DO NOTHING',
      [guild],
    )
    row = (await db.query(sql, [guild])).rows[0]
  }
  const s = settings.parse(row.settings)
  if (!row.premium) Object.assign(s, { color: '#e6e6e6', footer: 'Vamp' })
  return { ...row, s }
}
export async function audit(db, guild, actor, action) {
  await db.query('INSERT INTO audit(guild,actor,action) VALUES ($1,$2,$3)', [
    guild,
    actor,
    action.slice(0, 400),
  ])
}
export async function saveSettings(
  db,
  guild,
  actor,
  s,
  revision,
  author = null,
  after = null,
) {
  return transaction(db, async (c) => {
    const r = await c.query(
      'UPDATE guilds SET settings=$2,auto_author=coalesce($4,auto_author),revision=revision+1 WHERE id=$1 AND revision=$3',
      [guild, settings.parse(s), revision, author],
    )
    check(r.rowCount, 'Settings changed. Reload before saving.')
    if (after) await after(c)
    await audit(c, guild, actor, 'Updated server settings')
  })
}
export async function customize(db, guild, actor, name, body) {
  return transaction(db, async (c) => {
    await c.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [guild])
    if (body === null) {
      const r = await c.query(
        'DELETE FROM responses WHERE guild=$1 AND name=$2',
        [guild, name],
      )
      check(r.rowCount, 'No such custom command.')
    } else {
      const {
        rows: [r],
      } = await c.query(
        'SELECT count(*)::int AS total, bool_or(name=$2) AS exists FROM responses WHERE guild=$1',
        [guild, name],
      )
      const { premium } = await state(c, guild)
      check(
        !(
          await c.query('SELECT 1 FROM shortcuts WHERE guild=$1 AND name=$2', [
            guild,
            name,
          ])
        ).rowCount,
        'That name is already an alias.',
      )
      check(
        r.exists || r.total < (premium ? 100 : 10),
        'Custom command limit reached.',
      )
      await c.query(
        'INSERT INTO responses(guild,name,body) VALUES($1,$2,$3) ON CONFLICT(guild,name) DO UPDATE SET body=excluded.body',
        [guild, name, body],
      )
    }
    await audit(
      c,
      guild,
      actor,
      (body === null ? 'Removed ' : 'Saved ') + 'command ' + name,
    )
  })
}
export async function reward(db, guild, uid, type, rate = 10) {
  const rates = {
    daily: [100, '24 hours', 'last_daily'],
    work: [25, '1 hour', 'last_work'],
    xp: [rate, '60 seconds', 'last_xp'],
  }
  check(Object.hasOwn(rates, type), 'Unknown reward.')
  const [amt, wait, field] = rates[type],
    dest = type === 'xp' ? 'xp' : 'coins'
  const {
    rows: [r],
  } = await db.query(
    `INSERT INTO accounts(guild,uid,${dest},${field}) VALUES($1,$2,$3,now())
 ON CONFLICT(guild,uid) DO UPDATE SET ${dest}=accounts.${dest}+$3,${field}=now()
 WHERE accounts.${field} IS NULL OR accounts.${field}<=now()-$4::interval RETURNING ${dest} AS total`,
    [guild, uid, amt, wait],
  )
  return r?.total
}
export async function sendCoins(db, guild, uid, other, amount) {
  check(
    uid !== other &&
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      amount <= 10000,
    'Invalid transfer.',
  )
  return transaction(db, async (c) => {
    for (const u of [uid, other].sort())
      await c.query(
        'INSERT INTO accounts(guild,uid) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [guild, u],
      )
    await c.query(
      'SELECT uid FROM accounts WHERE guild=$1 AND uid IN($2,$3) ORDER BY uid FOR UPDATE',
      [guild, uid, other],
    )
    const r = await c.query(
      'UPDATE accounts SET coins=coins-$3 WHERE guild=$1 AND uid=$2 AND coins>=$3',
      [guild, uid, amount],
    )
    check(r.rowCount, 'Not enough coins.')
    await c.query(
      'UPDATE accounts SET coins=coins+$3 WHERE guild=$1 AND uid=$2',
      [guild, other, amount],
    )
  })
}
export const shop = { rose: 40, fang: 150, crown: 500 }
export async function buy(db, guild, uid, item) {
  check(Object.hasOwn(shop, item), 'Choose rose, fang or crown.')
  return transaction(db, async (c) => {
    check(
      (
        await c.query(
          'UPDATE accounts SET coins=coins-$3 WHERE guild=$1 AND uid=$2 AND coins>=$3',
          [guild, uid, shop[item]],
        )
      ).rowCount,
      'Not enough coins.',
    )
    await c.query(
      'INSERT INTO inventory(guild,uid,item) VALUES($1,$2,$3) ON CONFLICT(guild,uid,item) DO UPDATE SET qty=inventory.qty+1',
      [guild, uid, item],
    )
  })
}
