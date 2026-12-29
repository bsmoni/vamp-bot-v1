import { PermissionFlagsBits as P } from 'discord.js'
import { check } from './config.js'
import { safeRole } from './permissions.js'
import {
  lines,
  owner,
  confirm,
  member,
  requireBoth,
  expiry,
  saveValue,
  addEffect,
  removeEffect,
  note,
  modText,
  auditAction,
  validRole,
} from './mod-utils.js'
const jobs = new Map()
export async function restrictions(ctx, resolve, commands) {
  const { db, g, m, key, args: a } = ctx
  const rows = (
    await db.query(
      "SELECT name,value FROM mod_config WHERE guild=$1 AND name LIKE 'restrict:%'",
      [g.id],
    )
  ).rows
  if (!key.startsWith('restrictcommand-')) {
    if (m.id !== g.ownerId) {
      const allowed = rows.filter((r) =>
        r.name.startsWith('restrict:' + key + ':'),
      )
      check(
        !allowed.length || allowed.some((r) => m.roles.cache.has(r.value)),
        'You need a designated role for that command.',
      )
    }
    return null
  }
  owner(ctx)
  if (key === 'restrictcommand-list')
    return lines(rows.map((r) => r.name.split(':')[1] + ' • ' + r.value))
  if (key === 'restrictcommand-reset') {
    confirm(ctx)
    await db.query(
      "DELETE FROM mod_config WHERE guild=$1 AND name LIKE 'restrict:%'",
      [g.id],
    )
  } else {
    const [head, ...path] = a.command
      .toLowerCase()
      .replace(/^[/,]/, '')
      .split(/\s+/)
    const { key: target } = resolve(head, path)
    check(
      commands.has(target) &&
        !target.startsWith('restrictcommand-') &&
        !path.length,
      'Use a built-in command path.',
    )
    const role = validRole(ctx, g.roles.cache.get(a.role))
    await saveValue(
      ctx,
      'restrict:' + target + ':' + role.id,
      key.endsWith('remove') ? null : role.id,
    )
  }
  await auditAction(ctx, key + ' ' + (a.command || '') + ' ' + (a.role || ''))
  return 'Updated access restrictions. Discord permissions still apply.'
}
function color(v) {
  check(/^#?[0-9a-f]{6}$/i.test(v), 'Use a six-digit hex color.')
  return parseInt(v.replace('#', ''), 16)
}
async function mass(ctx, role) {
  const { g, m, args: a, key } = ctx
  owner(ctx)
  confirm(ctx)
  check(!jobs.has(g.id), 'A role task is already active.')
  const list = await g.members.fetch()
  const users = list.filter(
    (u) =>
      u.id !== m.id &&
      u.id !== g.client.user.id &&
      (key.includes('humans')
        ? !u.user.bot
        : key.includes('bots')
          ? u.user.bot
          : u.roles.cache.has(a.source)) &&
      u.roles.cache.has(role.id) === key.endsWith('remove'),
  )
  check(users.size && users.size <= 100, 'Select up to 100 affected members.')
  const job = { stop: false }
  jobs.set(g.id, job)
  return {
    text: 'Role task started. Use ,role cancel to stop it.',
    after: async () => {
      let done = 0
      try {
        for (const u of users.values()) {
          if (job.stop || m.id !== g.ownerId) break
          const victim = await member(ctx, u.id)
          safeRole(g, role, m)
          if (key.endsWith('remove')) await victim.roles.remove(role, note(ctx))
          else await victim.roles.add(role, note(ctx))
          done++
        }
      } finally {
        jobs.delete(g.id)
        await auditAction(ctx, key + ' processed ' + done + ' members.')
      }
    },
  }
}
export async function roles(ctx) {
  const { g, m, db, key, args: a } = ctx
  requireBoth(ctx, P.ManageRoles)
  if (key === 'role-cancel') {
    owner(ctx)
    const job = jobs.get(g.id)
    check(job, 'No running task.')
    job.stop = true
    return 'Cancellation requested.'
  }
  if (key === 'role-create') {
    check(a.name.length <= 100, 'Maximum 100 characters.')
    const role = await g.roles.create({
      name: a.name,
      permissions: [],
      reason: note(ctx),
    })
    await auditAction(ctx, 'Created role ' + role.id)
    return 'Created role ' + role.id
  }
  if (key === 'temprole-list' || key === 'stickyrole-list') {
    const { rows } = await db.query(
      'SELECT * FROM mod_effects WHERE guild=$1 AND kind LIKE $2 ORDER BY uid LIMIT 40',
      [g.id, key === 'temprole-list' ? 'temp:%' : 'sticky:%'],
    )
    return lines(
      rows.map(
        (r) =>
          r.uid +
          ' • ' +
          r.value +
          (r.expires ? ' • <t:' + Math.floor(r.expires / 1000) + ':R>' : ''),
      ),
    )
  }
  if (key === 'staffrole') {
    owner(ctx)
    const r = validRole(ctx, g.roles.cache.get(a.role))
    const staff = await db.query(
      'SELECT 1 FROM mod_config WHERE guild=$1 AND name=$2',
      [g.id, 'staff:' + r.id],
    )
    await saveValue(ctx, 'staff:' + r.id, staff.rowCount ? null : r.id)
    await auditAction(ctx, 'Updated staff role ' + r.id)
    return (
      (staff.rowCount ? 'Removed ' : 'Marked ') + r.id + ' as a staff role.'
    )
  }
  if (key === 'stripstaff' || key === 'role-restore') {
    owner(ctx)
    if (key === 'stripstaff') confirm(ctx)
    const victim = await member(ctx)
    const list =
      key === 'role-restore'
        ? (
            await db.query(
              "SELECT value FROM mod_effects WHERE guild=$1 AND uid=$2 AND kind LIKE 'restore:%'",
              [g.id, a.user],
            )
          ).rows
        : (
            await db.query(
              "SELECT value FROM mod_config WHERE guild=$1 AND name LIKE 'staff:%'",
              [g.id],
            )
          ).rows
    let changed = 0
    for (const r of list) {
      const role = g.roles.cache.get(r.value)
      if (!role) continue
      if (key === 'stripstaff' && victim.roles.cache.has(role.id)) {
        validRole(ctx, role)
        await victim.roles.remove(role, note(ctx))
        await addEffect(ctx, 'restore:' + role.id, a.user, role.id)
        changed++
      } else if (key === 'role-restore') {
        safeRole(g, role, m)
        await victim.roles.add(role, note(ctx))
        await removeEffect(ctx, 'restore:' + role.id, a.user)
        changed++
      }
    }
    await auditAction(ctx, key + ' ' + a.user + ' • ' + changed)
    return 'Updated ' + changed + ' roles.'
  }
  const role =
    key === 'role-topcolor' ? m.roles.highest : g.roles.cache.get(a.role)
  if (key === 'role-topcolor') owner(ctx)
  safeRole(g, role, m)
  check(
    !(
      await db.query(
        "SELECT 1 FROM mod_config WHERE guild=$1 AND name LIKE 'restriction:%' AND value=$2",
        [g.id, role.id],
      )
    ).rowCount,
    'Moderation roles cannot be managed here.',
  )
  if (key.match(/^role-(humans|bots|has)/)) {
    if (a.source) validRole(ctx, g.roles.cache.get(a.source))
    return mass(ctx, role)
  }
  if (key === 'role-delete') {
    owner(ctx)
    confirm(ctx)
    check(!role.members.size, 'Remove members first.')
    await role.delete(note(ctx))
  } else if (key === 'role-edit') {
    check(a.name.length <= 100, 'Maximum 100 characters.')
    await role.setName(a.name, note(ctx))
  } else if (key === 'role-hoist') await role.setHoist(!role.hoist, note(ctx))
  else if (key === 'role-mentionable') {
    owner(ctx)
    await role.setMentionable(!role.mentionable, note(ctx))
  } else if (key === 'role-icon') {
    check(
      /^\p{Extended_Pictographic}$/u.test(a.icon),
      'Provide one Unicode emoji, not a URL.',
    )
    await role.edit({ unicodeEmoji: a.icon, reason: note(ctx) })
  } else if (
    key === 'role-color' ||
    key === 'role-topcolor' ||
    key === 'role-color-gradient'
  ) {
    await role.edit({
      colors: {
        primaryColor: color(a.color),
        ...(a.second ? { secondaryColor: color(a.second) } : {}),
      },
      reason: note(ctx),
    })
  } else {
    const u = await member(ctx)
    if (key.startsWith('stickyrole-')) {
      owner(ctx)
      if (key === 'stickyrole-add')
        await addEffect(ctx, 'sticky:' + role.id, u.id, role.id)
      else await removeEffect(ctx, 'sticky:' + role.id, u.id)
    } else if (key === 'temprole') {
      check(!u.roles.cache.has(role.id), 'Already has this role.')
      const kind = 'temp:' + role.id
      check(
        (await addEffect(ctx, kind, u.id, role.id, expiry(a.duration)))
          .rowCount,
        'Already scheduled.',
      )
      try {
        await u.roles.add(role, note(ctx))
      } catch (e) {
        await removeEffect(ctx, kind, u.id)
        throw e
      }
    } else if (
      key === 'role-remove' ||
      (key === 'role' && u.roles.cache.has(role.id))
    ) {
      await u.roles.remove(role, note(ctx))
      await removeEffect(ctx, 'temp:' + role.id, u.id)
      await addEffect(ctx, 'restore:' + role.id, u.id, role.id)
    } else await u.roles.add(role, note(ctx))
  }
  await auditAction(ctx, key + ' • ' + role.id + ' ' + (a.user || ''))
  return 'Updated role ' + modText(role.name) + '.'
}
