import { PermissionFlagsBits as P } from 'discord.js'
import { audit, transaction, saveSettings, reward } from './db.js'
import { check, id, safe } from './config.js'
import { live, safeRole, textChannel } from './permissions.js'
import { owner, confirm, lines, requireBoth } from './mod-utils.js'
import { clean, card } from './common.js'
import {
  configChannel,
  destination,
  options,
  saveOptions,
} from './community-config.js'
const level = (xp) => 1 + Math.floor(xp / 100)
const defaultText = '{user} reached level {level}!'
export async function award(db, g, m, xp) {
  const rows = (
    await db.query(
      'SELECT role,actor FROM community_rewards WHERE guild=$1 AND level<=$2 ORDER BY level',
      [g.id, level(xp)],
    )
  ).rows
  let granted = 0,
    skipped = 0
  for (const r of rows) {
    if (m.roles.cache.has(r.role)) continue
    try {
      const role = g.roles.cache.get(r.role)
      const actor = await live(g, r.actor)
      safeRole(g, role, actor)
      await m.roles.add(role, 'Vamp • Level reward')
      granted++
    } catch {
      skipped++
    }
  }
  return { granted, skipped }
}
export async function earn(db, st, msg) {
  const { guild: g, member: m, channel: ch } = msg
  const cfg = await options(db, g.id, 'levels')
  if (
    cfg.ignore?.includes(ch.id) ||
    cfg.ignore?.some((r) => m.roles.cache.has(r))
  )
    return
  const rate = cfg.rate || 10
  const xp = await reward(db, g.id, m.id, 'xp', rate)
  if (!xp || level(xp) === level(xp - rate)) return
  await award(db, g, m, xp)
  const dest = destination(g, cfg.channel)
  if (!dest || cfg.text === 'off') return
  const content = (cfg.text || defaultText).replace(
    /\{(user|level|xp|server)\}/g,
    (_, k) =>
      ({
        user: clean(m.displayName),
        level: level(xp),
        xp,
        server: clean(g.name),
      })[k],
  )
  await dest.send({
    embeds: [card(st.s, 'Level up', content)],
    allowedMentions: safe,
  })
}
async function rewards(ctx) {
  const { db, g, m, args: a } = ctx
  if (!a.level) {
    check(!a.role && !a.setting, 'Specify a level first.')
    const rows = (
      await db.query(
        'SELECT level,role FROM community_rewards WHERE guild=$1 ORDER BY level',
        [g.id],
      )
    ).rows
    return lines(
      rows.map((x) => 'Level ' + x.level + ' • <@&' + x.role + '>'),
      'No level rewards configured.',
    )
  }
  requireBoth(ctx, P.ManageRoles, ctx.ch)
  if (a.setting === 'off') {
    await db.query(
      'DELETE FROM community_rewards WHERE guild=$1 AND level=$2',
      [g.id, a.level],
    )
  } else {
    check(!a.setting || a.setting === 'on', 'Use on or off.')
    safeRole(g, g.roles.cache.get(a.role), m)
    await transaction(db, async (c) => {
      await c.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [g.id])
      const count = (
        await c.query(
          'SELECT count(*)::int AS n, bool_or(level=$2) AS exists FROM community_rewards WHERE guild=$1',
          [g.id, a.level],
        )
      ).rows[0]
      check(count.n < 100 || count.exists, 'Limit of 100 level rewards.')
      await c.query(
        'INSERT INTO community_rewards(guild,level,role,actor) VALUES($1,$2,$3,$4) ON CONFLICT(guild,level) DO UPDATE SET role=excluded.role,actor=excluded.actor',
        [g.id, a.level, a.role, m.id],
      )
    })
  }
  await audit(db, g.id, m.id, 'Updated reward for level ' + a.level)
  return 'Level reward updated. Existing roles are not removed. Use /levels sync for eligible members.'
}
async function settings(ctx) {
  const { db, g, m, st, args: a } = ctx
  const cfg = await options(db, g.id, 'levels')
  const patch = {}
  if (a.setting) {
    check(['on', 'off'].includes(a.setting), 'Choose on or off.')
    await saveSettings(
      db,
      g.id,
      m.id,
      { ...st.s, xp: a.setting === 'on' },
      st.revision,
    )
  }
  if (a.channel) patch.channel = configChannel(ctx, a.channel).id
  if (a.rate) patch.rate = a.rate
  if (a.ignore) {
    const value = a.ignore.replace(/^<(?:#|@&)(\d+)>$/, '$1')
    check(
      textChannel(g.channels.cache.get(value)) ||
        (g.roles.cache.has(value) && value !== g.id),
      'Use a text channel or role ID.',
    )
    const ignore = new Set(cfg.ignore || [])
    if (ignore.has(value)) ignore.delete(value)
    else ignore.add(value)
    check(ignore.size <= 50, 'Limit of 50 exclusions.')
    patch.ignore = [...ignore]
  }
  if (a.text) patch.text = a.text.trim()
  if (Object.keys(patch).length) await saveOptions(ctx, 'levels', patch)
  const current = { ...cfg, ...patch }
  return [
    'XP: ' +
      ((a.setting ? a.setting === 'on' : st.s.xp) ? 'On' : 'Off') +
      ' • ' +
      (current.rate || 10) +
      ' XP per minute',
    'Level-up channel: ' +
      (current.channel ? '<#' + current.channel + '>' : 'None'),
    'Message: ' + clean(current.text || defaultText),
    'Excluded IDs: ' + (current.ignore?.join(', ') || 'None'),
  ]
    .join('\n')
    .slice(0, 1850)
}

async function batch(ctx) {
  const { db, g, args: a, m, key } = ctx
  const cleanUp = key === 'levels-cleanup'
  if (cleanUp) {
    owner(ctx)
    confirm(ctx)
  } else requireBoth(ctx, P.ManageRoles, ctx.ch)
  const rows = (
    await db.query(
      'SELECT uid,xp FROM accounts WHERE guild=$1 AND ($2::text IS NULL OR uid=$2) ORDER BY uid LIMIT 25 OFFSET $3',
      [g.id, a.user || null, a.user ? 0 : ((a.page || 1) - 1) * 25],
    )
  ).rows
  let skipped = 0,
    changed = 0
  for (const row of rows) {
    const user = await live(g, row.uid).catch((e) => {
      if (e.code === 10007) return null
      throw e
    })
    if (cleanUp) {
      if (!user)
        changed += (
          await db.query(
            'UPDATE accounts SET xp=0,last_xp=NULL WHERE guild=$1 AND uid=$2 AND xp=$3 AND xp>0',
            [g.id, row.uid, row.xp],
          )
        ).rowCount
    } else if (user && !user.user.bot) {
      const result = await award(db, g, user, row.xp)
      changed += result.granted
      skipped += result.skipped
    } else skipped++
  }
  await audit(db, g.id, m.id, key + ' • ' + changed + ' changes')
  return (
    rows.length +
    ' accounts checked. ' +
    changed +
    (cleanUp
      ? ' XP records cleared.'
      : ' roles added. ' + skipped + ' skipped.')
  )
}
async function setXP(ctx) {
  const { db, g, m, args: a, key } = ctx
  if (key === 'levels-reset' || key === 'levels-import') {
    owner(ctx)
    confirm(ctx)
  }
  const values = new Map()
  if (key === 'levels-import') {
    const pairs = a.text.split(/[,\n]/)
    check(pairs.length <= 50, 'Import up to 50 users at a time.')
    for (const pair of pairs) {
      const match = /^(\d{17,20})\s*=\s*(\d{1,8})$/.exec(pair.trim())
      check(
        match && +match[2] <= 10000000 && !values.has(match[1]),
        'Use unique ID=XP pairs with 0–10,000,000 XP.',
      )
      values.set(match[1], +match[2])
    }
  } else if (a.user) {
    check(id.safeParse(a.user).success, 'Choose a server member.')
    values.set(
      a.user,
      key === 'levels-reset'
        ? 0
        : key === 'levels-setlevel'
          ? (a.level - 1) * 100
          : a.xp,
    )
  }
  for (const uid of values.keys()) {
    const member = await live(g, uid)
    check(member && !member.user.bot, 'Use current, non-bot members.')
  }
  return transaction(db, async (c) => {
    let result
    if (key === 'levels-reset') {
      const r = await c.query(
        'UPDATE accounts SET xp=0,last_xp=NULL WHERE guild=$1 AND ($2::text IS NULL OR uid=$2)',
        [g.id, a.user || null],
      )
      result =
        'XP reset for ' +
        r.rowCount +
        ' accounts. Coins, inventory and roles are unchanged.'
    } else if (key === 'levels-removexp') {
      const r = await c.query(
        'UPDATE accounts SET xp=greatest(0,xp-$3) WHERE guild=$1 AND uid=$2 RETURNING xp',
        [g.id, a.user, a.xp],
      )
      result = 'Remaining XP: ' + (r.rows[0]?.xp || 0)
    } else {
      for (const [uid, xp] of [...values].sort())
        await c.query(
          'INSERT INTO accounts(guild,uid,xp) VALUES($1,$2,$3) ON CONFLICT(guild,uid) DO UPDATE SET xp=excluded.xp',
          [g.id, uid, xp],
        )
      result =
        'Saved XP for ' +
        values.size +
        ' members. Use /levels sync to apply rewards.'
    }
    await audit(c, g.id, m.id, key + ' • ' + (a.user || values.size || 'all'))
    return result
  })
}
export async function levels(ctx) {
  switch (ctx.key) {
    case 'levels-config':
    case 'levels-messages':
      return settings(ctx)
    case 'levels-roles':
      return rewards(ctx)
    case 'levels-cleanup':
    case 'levels-sync':
      return batch(ctx)
    case 'levels-reset':
    case 'levels-import':
    case 'levels-setxp':
    case 'levels-setlevel':
    case 'levels-removexp':
      return setXP(ctx)
    default:
      check(false, 'Unknown leveling command.')
  }
}
