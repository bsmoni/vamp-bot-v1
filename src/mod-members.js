import { PermissionFlagsBits as P } from 'discord.js'
import { check, id } from './config.js'
import { live, above } from './permissions.js'
import { record } from './mod-cases.js'
import {
  lines,
  member,
  subject,
  requireBoth,
  note,
  owner,
  confirm,
  millis,
  expiry,
  configValue,
  saveValue,
  addEffect,
  effect,
  removeEffect,
  voiceChannel,
  modText,
  auditAction,
} from './mod-utils.js'
const unbans = new Map()
export async function punish(ctx) {
  const { g, db, key, args: a } = ctx
  const uid = a.user || a.id
  const why = note(ctx)
  if (key === 'timeout-list') {
    const { rows } = await db.query(
      "SELECT uid FROM mod_effects WHERE guild=$1 AND kind='timeout' AND expires>now()",
      [g.id],
    )
    const ids = new Set([
      ...g.members.cache.filter((u) => u.isCommunicationDisabled()).keys(),
      ...rows.map((r) => r.uid),
    ])
    return lines(
      [...ids].slice(0, 40).map((uid) => uid),
      'No known active timeouts.',
    )
  }
  if (key === 'hardban-list') {
    const { rows } = await db.query(
      "SELECT uid FROM mod_effects WHERE guild=$1 AND kind='hardban' ORDER BY uid LIMIT 50",
      [g.id],
    )
    return lines(rows.map((r) => r.uid))
  }
  if (key === 'ban-purge') {
    owner(ctx)
    await saveValue(ctx, 'ban-days', String(a.days))
    await auditAction(ctx, 'Default ban deletion set to ' + a.days + ' days')
    return 'Default ban deletion: ' + a.days + ' days.'
  }
  if (key === 'unban-all' || key === 'unban-cancel') return bulkUnban(ctx)
  if (key === 'unban') {
    check(id.safeParse(uid).success, 'Use a user ID.')
    const hard = await effect(ctx, 'hardban', uid)
    if (hard) {
      owner(ctx)
      await removeEffect(ctx, 'hardban', uid)
    }
    try {
      await g.bans.remove(uid, why)
    } catch (e) {
      if (hard) await addEffect(ctx, 'hardban', uid, hard.value)
      throw e
    }
    await removeEffect(ctx, 'tempban', uid)
    return record(ctx, key, uid)
  }
  if (['ban', 'tempban', 'hardban', 'softban'].includes(key)) {
    let kind = key === 'ban' ? (a.type || 'normal').toLowerCase() : key
    if (kind === 'hard' || kind === 'soft') kind += 'ban'
    if (kind === 'normal') kind = a.duration ? 'tempban' : 'ban'
    check(
      ['ban', 'hardban', 'tempban', 'softban'].includes(kind) &&
        (!a.duration || kind === 'tempban'),
      'Choose normal, hard, soft or a temporary ban.',
    )
    if (kind === 'hardban') owner(ctx)
    const target = await subject(ctx, uid)
    if (target) check(target.bannable, 'Vamp cannot ban that member.')
    else owner(ctx)
    const days =
      kind === 'softban'
        ? 1
        : (a.delete_messages ??
          Number((await configValue(ctx, 'ban-days')) || 0))
    check(
      Number.isInteger(days) && days >= 0 && days <= 7,
      'Choose 0 to 7 days.',
    )
    const until = kind === 'tempban' ? expiry(a.duration) : null
    check(kind !== 'tempban' || until, 'Include a duration for a tempban.')
    const stamp = why.slice(0, 380)
    check(
      !(await effect(ctx, 'hardban', uid)) &&
        !(await effect(ctx, 'tempban', uid)),
      'An existing ban is being tracked. Remove it first.',
    )
    const track = kind === 'tempban' || kind === 'hardban'
    if (track) {
      const saved = await addEffect(ctx, kind, uid, stamp, until)
      check(saved.rowCount, 'This account already has a tracked ban.')
    }
    try {
      await g.bans.create(uid, {
        reason: stamp,
        deleteMessageSeconds: days * 86400,
      })
    } catch (e) {
      if (track) await removeEffect(ctx, kind, uid)
      throw e
    }
    if (kind === 'softban') {
      try {
        await g.bans.remove(uid, why)
      } catch {
        await record(ctx, 'ban', uid, target)
        return 'The ban succeeded but the unban failed. Review the ban list.'
      }
    }
    return record(ctx, kind, uid, target)
  }
  const victim = await member(ctx, uid)
  if (key === 'warn') return record(ctx, key, uid, victim)
  if (key === 'clearwarnings') {
    const r = await db.query('DELETE FROM warnings WHERE guild=$1 AND uid=$2', [
      g.id,
      uid,
    ])
    await auditAction(ctx, 'Cleared ' + r.rowCount + ' warnings for ' + uid)
    return 'Removed ' + r.rowCount + ' warnings.'
  }
  if (key === 'kick') {
    check(victim.kickable, 'Vamp cannot kick this member.')
    await victim.kick(why)
  } else if (['timeout', 'untimeout'].includes(key)) {
    check(victim.moderatable, 'Vamp cannot timeout this member.')
    const ms = key === 'timeout' ? millis(a.duration || '10m', 40320) : null
    await victim.timeout(ms, why)
    await removeEffect(ctx, 'timeout', uid)
    if (ms) await addEffect(ctx, 'timeout', uid, '', new Date(Date.now() + ms))
  } else check(false, 'Unknown action.')
  return record(ctx, key, uid, victim)
}
async function bulkUnban(ctx) {
  const { g, m, key } = ctx
  owner(ctx)
  if (key === 'unban-cancel') {
    const task = unbans.get(g.id)
    check(task, 'No active mass unban.')
    task.stopped = true
    return 'Cancellation requested.'
  }
  confirm(ctx)
  check(!unbans.has(g.id), 'An unban task is already running.')
  const task = { stopped: false }
  unbans.set(g.id, task)
  return {
    text: 'Started unban task. Use /unban cancel to stop it.',
    after: async () => {
      let count = 0,
        failed = false
      try {
        let after
        while (!task.stopped) {
          const list = await g.bans.fetch({ limit: 100, after, cache: false })
          if (!list.size) break
          for (const [uid] of list) {
            if (task.stopped) break
            after = uid
            if (await effect(ctx, 'hardban', uid)) continue
            check(g.ownerId === m.id, 'Owner changed.')
            await g.bans.remove(uid, note(ctx))
            await removeEffect(ctx, 'tempban', uid)
            count++
            await record(ctx, 'unban', uid)
          }
          if (list.size < 100) break
        }
      } catch {
        failed = true
      } finally {
        unbans.delete(g.id)
        await auditAction(
          ctx,
          'Unban task ' +
            (failed ? 'failed' : task.stopped ? 'cancelled' : 'completed') +
            ' after ' +
            count +
            ' unbans.',
        )
      }
    },
  }
}
export async function nickname(ctx) {
  const { key, args: a, g, db } = ctx
  if (key === 'forcenickname-list') {
    const { rows } = await db.query(
      "SELECT uid,value FROM mod_effects WHERE guild=$1 AND kind='nickname' ORDER BY uid LIMIT 30",
      [g.id],
    )
    return lines(rows.map((r) => r.uid + ' • ' + modText(r.value)))
  }
  const victim = await member(ctx)
  check(victim.manageable, 'Cannot change this nickname.')
  const forced = await effect(ctx, 'nickname', a.user)
  if (key === 'forcenickname-remove') {
    check(forced, 'No enforced nickname.')
    await removeEffect(ctx, 'nickname', a.user)
  } else {
    check(!forced, 'Remove the existing enforced nickname first.')
    const name = a.nickname || (key === 'rename' ? null : victim.displayName)
    check(
      !name || name.length <= 32,
      'Nicknames must be at most 32 characters.',
    )
    await victim.setNickname(name, note(ctx))
    if (key === 'forcenickname-set')
      await addEffect(ctx, 'nickname', a.user, name)
  }
  await auditAction(ctx, key + ' ' + a.user)
  return 'Nickname settings updated.'
}
export async function move(ctx) {
  const { m, args: a, key } = ctx
  const to = voiceChannel(ctx)
  if (key === 'channel-moveall') confirm(ctx)
  const ids =
    key === 'drag'
      ? [a.user, a.user2, a.user3, a.user4, a.user5].filter(Boolean)
      : [...voiceChannel(ctx, m.voice?.channelId).members.keys()].filter(
          (x) => x !== m.id,
        )
  check(
    ids.length && ids.length <= 25 && new Set(ids).size === ids.length,
    'Choose 1–25 different members.',
  )
  const people = []
  for (const uid of ids) {
    const victim = await member(ctx, uid)
    const from = victim.voice.channel
    check(
      from && from.id !== to.id,
      'Choose members connected to a different channel.',
    )
    requireBoth(ctx, P.MoveMembers, from)
    check(
      to.permissionsFor(victim)?.has([P.ViewChannel, P.Connect]),
      'A member cannot join the destination.',
    )
    people.push(victim)
  }
  for (const person of people) await person.voice.setChannel(to, note(ctx))
  await auditAction(ctx, key + ' • ' + people.length + ' moved to ' + to.id)
  return 'Moved ' + people.length + ' members.'
}
export async function misc(ctx) {
  const { g, m, key, args: a } = ctx
  if (key === 'permissions') {
    const u = a.user ? await live(g, a.user) : m
    return (
      ctx.ch.permissionsFor(u).toArray().join(', ').slice(0, 1800) ||
      'No permissions here.'
    )
  }
  if (key === 'dump') {
    const role = g.roles.cache.get(a.role)
    check(role && above(m, role), 'Choose a role below yours.')
    return lines(
      role.members.map((u) => u.id).slice(0, 60),
      'No cached members for this role.',
    )
  }
  if (key === 'clearinvites') {
    owner(ctx)
    confirm(ctx)
    requireBoth(ctx, P.ManageGuild)
    const invites = await g.invites.fetch()
    for (const invite of invites.values()) await invite.delete(note(ctx))
    await auditAction(ctx, 'Removed ' + invites.size + ' invites')
    return 'Removed ' + invites.size + ' invites.'
  }
  const members = [...g.members.cache.values()]
    .filter(
      (u) =>
        u.joinedTimestamp &&
        !u.user.bot &&
        !u.permissions.has(P.Administrator) &&
        u.id !== m.id &&
        u.id !== g.ownerId,
    )
    .sort((a, b) => b.joinedTimestamp - a.joinedTimestamp)
  if (key === 'newmembers')
    return lines(
      members
        .slice(0, 20)
        .map(
          (u) => u.id + ' • <t:' + Math.floor(u.joinedTimestamp / 1000) + ':R>',
        ),
    )
  owner(ctx)
  confirm(ctx)
  const targets =
    key === 'raid'
      ? members.filter(
          (u) => Date.now() - u.joinedTimestamp < a.minutes * 60000,
        )
      : members.slice(0, a.count)
  check(
    targets.length && targets.length <= 10,
    'Select 1–10 recent joins at a time.',
  )
  for (const u of targets) await member(ctx, u.id)
  for (const u of targets)
    await punish({
      ...ctx,
      key: key === 'raid' ? 'kick' : 'ban',
      args: { user: u.id, reason: 'Recent join review', delete_messages: 0 },
    })
  return 'Processed ' + targets.length + ' members.'
}
