import { Routes, PermissionFlagsBits as P } from 'discord.js'
import { z } from 'zod'
import sharp from 'sharp'
import { check, id } from './config.js'
import { audit, state, transaction } from './db.js'
export function activeEntitlement(e, app, sku, uid, now = Date.now()) {
  return (
    e.application_id === app &&
    e.sku_id === sku &&
    e.user_id === uid &&
    !e.guild_id &&
    !e.deleted &&
    !e.consumed &&
    (!e.starts_at || Date.parse(e.starts_at) <= now) &&
    (!e.ends_at || Date.parse(e.ends_at) > now)
  )
}
export function storeLink(app, sku) {
  return sku
    ? 'https://discord.com/application-directory/' + app + '/store/' + sku
    : null
}
export async function brand({ db, g, m, st }, input) {
  check(st.premium, 'An active Premium subscription is required.')
  check(m.permissions.has(P.ManageGuild), 'Manage Server is required.')
  const { nick, image, reset } = z
    .object({
      nick: z.string().trim().max(32),
      image: z.string().max(1500000).optional(),
      reset: z.boolean().optional(),
    })
    .strict()
    .parse(input)
  const update = {
    nick: nick || null,
    reason: 'Vamp Premium settings by ' + m.id,
  }
  if (reset) update.avatar = null
  else if (image) {
    check(
      /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(image),
      'Choose a PNG, JPEG or WebP file.',
    )
    const bytes = Buffer.from(image.split(',')[1], 'base64')
    check(bytes.length <= 1048576, 'Maximum image size is 1 MB.')
    try {
      const img = sharp(bytes, { limitInputPixels: 4000000, failOn: 'error' })
      const md = await img.metadata()
      check(
        ['png', 'jpeg', 'webp'].includes(md.format) && !(md.pages > 1),
        'Use a static image.',
      )
      update.avatar = await img
        .rotate()
        .resize(512, 512, { fit: 'cover' })
        .png()
        .toBuffer()
    } catch {
      check(false, 'Choose a static PNG, JPEG or WebP up to 4 megapixels.')
    }
  }
  await g.members.editMe(update)
  await db.query('UPDATE guilds SET branded=$2 WHERE id=$1', [
    g.id,
    !!(nick || update.avatar || (!reset && g.members.me.avatar)),
  ])
  await audit(db, g.id, m.id, 'Changed server profile')
}
export async function revertExpired(db, g) {
  const st = await state(db, g.id)
  if (!st.premium && st.branded) {
    await g.members.editMe({
      nick: null,
      avatar: null,
      reason: 'Vamp Premium expired',
    })
    await db.query('UPDATE guilds SET branded=false WHERE id=$1', [g.id])
  }
}
// Coalesce concurrent checks for the same buyer, even across servers.
const inflight = new Map()
async function verify(db, client, conf, uid, force) {
  const { app, sku } = conf
  if (!force) {
    const found = await db.query(
      `SELECT paid_until>now() AS active FROM subscribers
      WHERE uid=$1 AND app=$2 AND sku=$3 AND checked_at>now()-interval '5 minutes'`,
      [uid, app, sku],
    )
    if (found.rowCount) return !!found.rows[0].active
  }
  const query = new URLSearchParams({
    user_id: uid,
    sku_ids: sku,
    exclude_ended: 'true',
    exclude_deleted: 'true',
  })
  const list = await client.rest.get(Routes.entitlements(app), { query })
  const now = Date.now()
  const active = list.filter((e) => activeEntitlement(e, app, sku, uid, now))
  const latest = Math.max(
    0,
    ...active.map((e) => (e.ends_at ? Date.parse(e.ends_at) : Infinity)),
  )
  // Fail closed if Discord is unreachable beyond the short recheck window.
  const expiry = latest ? new Date(Math.min(latest, now + 600000)) : null
  await db.query(
    `INSERT INTO subscribers(uid,app,sku,paid_until) VALUES($1,$2,$3,$4)
    ON CONFLICT(uid) DO UPDATE SET app=$2,sku=$3,checked_at=now(),paid_until=$4`,
    [uid, app, sku, expiry],
  )
  if (!expiry) await db.query('DELETE FROM premium_links WHERE uid=$1', [uid])
  return !!expiry
}
export async function personal(db, client, conf, uid, force = false) {
  if (!conf.sku) return false
  const key = [conf.app, conf.sku, uid].join(':')
  const pending = inflight.get(key)
  if (pending && !force) return pending
  const work = (pending ? pending.catch(() => {}) : Promise.resolve()).then(
    () => verify(db, client, conf, uid, force),
  )
  inflight.set(key, work)
  try {
    return await work
  } finally {
    if (inflight.get(key) === work) inflight.delete(key)
  }
}
export async function linkPremium({ db, g, m, conf }, enable) {
  check(
    m.guild?.id === g.id && m.permissions.has(P.ManageGuild),
    'Manage Server is required.',
  )
  if (enable) {
    check(
      await personal(db, g.client, conf, m.id, true),
      'No active personal subscription found.',
    )
  }
  await transaction(db, async (c) => {
    await c.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [g.id])
    if (enable) {
      const r = await c.query(
        `INSERT INTO premium_links(guild,uid)
        SELECT $1,uid FROM subscribers WHERE uid=$2 AND paid_until>now()
        ON CONFLICT(guild) DO UPDATE SET verified_at=now() WHERE premium_links.uid=$2`,
        [g.id, m.id],
      )
      check(
        r.rowCount,
        'This server already has a sponsor or your subscription ended.',
      )
    } else {
      const r = await c.query(
        'DELETE FROM premium_links WHERE guild=$1 AND uid=$2',
        [g.id, m.id],
      )
      check(
        r.rowCount,
        'Only the subscriber who activated this server can unlink it.',
      )
    }
    await audit(
      c,
      g.id,
      m.id,
      enable ? 'Activated server Premium' : 'Unlinked server Premium',
    )
  })
  if (!enable) await revertExpired(db, g)
}
